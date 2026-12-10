/**
 * VowelCoach.js
 * ガイド付き母音練習の採点と助言。
 *
 *  - 目標領域: 日本語5母音の基準値 (低めの成人の声) を、話者の声道の長さに合わせて一様に拡大縮小する。
 *    倍率 k は 5 母音の F1・F2 の対数平均の比から推定する (一様スケーリング)。
 *    Lobanov 法のように母音空間の広がりまで正規化すると「はっきり発音できているか」が見えなくなるため、
 *    声道長の違いだけを補正するこの方式を使う。
 *  - 母音ごとの得点: 目標楕円の中心からの正規化距離をガウス減衰で 0-100 点に変換し、フレーム平均を取る
 *    (中心=100点、楕円の境界≈61点、境界の2倍≈14点)。2026-12-10 から、推定のまちがいと思われる点 (reliablePoints で外す点。
 *    母音の図と同じきまり) は平均に入れない
 *  - 母音空間の広さ: い・え・あ・お・う の中央値を結んだ五角形の面積を、目標の五角形との比 (%) で表す
 *  - 助言: 音響のずれ (F1/F2) と、同じ練習中の口の形 (顎の開き・口角・唇の丸め) の母音間の差を組み合わせる
 *  - 点数 (0-100) は計算と記録に使い続けるが、画面では既定で出さない。そのときの伝え方 (ことば) は
 *    STATE_WORDS と compareWord() にまとめてある
 * Exported as global object for non-module usage
 */
window.VowelCoach = (function () {
    'use strict';

    const BASE = [
        { t: 'い', f1: 320, f2: 2400, r1: 90, r2: 350 },
        { t: 'え', f1: 500, f2: 1950, r1: 100, r2: 300 },
        { t: 'あ', f1: 800, f2: 1300, r1: 130, r2: 250 },
        { t: 'お', f1: 500, f2: 900, r1: 100, r2: 180 },
        { t: 'う', f1: 350, f2: 1350, r1: 90, r2: 250 }
    ];
    const ORDER = ['い', 'え', 'あ', 'お', 'う']; // 母音空間を一周する順
    // 練習で出す順。2026-12-06 から あいうえお (2026-12-05 から台本の あえいうえおあお にしていたが、使う人の判断でもどした)。
    // 同じ母音が2回出る並びにしたときは、2回ぶんの声をまとめて、母音ごとに1つの結果にする (analyzeGuided)
    const PRACTICE_ORDER = ['あ', 'い', 'う', 'え', 'お'];
    const VOWELS = ['あ', 'い', 'う', 'え', 'お']; // 結果に出す順

    const VOICE_TYPES = {
        auto: { k: null, label: '自動（母音練習の結果から推定）' },
        male: { k: 1.0, label: '低めの声（成人男性の目安）' },
        female: { k: 1.15, label: '高めの声（成人女性の目安）' },
        child: { k: 1.3, label: '子どもの声' }
    };
    const K_MIN = 0.8, K_MAX = 1.5;

    const median = (a) => {
        if (!a.length) return NaN;
        const s = [...a].sort((p, q) => p - q);
        const m = s.length >> 1;
        return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    const mean = (a) => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
    const sd = (a) => {
        if (a.length < 2) return NaN;
        const m = mean(a);
        return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / a.length);
    };
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const toBark = (hz) => (hz > 0 ? (26.81 * hz) / (1960 + hz) - 0.53 : NaN);

    /** 母音中央値マップ {あ:{F1,F2,F3?}, ...} から tVSA/pVSA (Hz²/Bark²), VAI, FCR を求める */
    function computeMetrics(medians) {
        const has = (v) => medians && medians[v] && medians[v].F1 > 0 && medians[v].F2 > 0;
        const tri = ['い', 'あ', 'う'];
        let tVSA = null, tVSABark = null, VAI = null, FCR = null;
        if (tri.every(has)) {
            tVSA = polygonArea(tri.map(v => ({ x: medians[v].F2, y: medians[v].F1 })));
            tVSABark = polygonArea(tri.map(v => ({ x: toBark(medians[v].F2), y: toBark(medians[v].F1) })));
            const denom = medians['い'].F1 + medians['う'].F1 + medians['う'].F2 + medians['あ'].F2;
            const num = medians['い'].F2 + medians['あ'].F1;
            if (denom > 0 && num > 0) {
                VAI = num / denom;
                FCR = 1 / VAI;
            }
        }
        let pVSA = null, pVSABark = null;
        if (ORDER.every(has)) {
            pVSA = polygonArea(ORDER.map(v => ({ x: medians[v].F2, y: medians[v].F1 })));
            pVSABark = polygonArea(ORDER.map(v => ({ x: toBark(medians[v].F2), y: toBark(medians[v].F1) })));
        }
        return { tVSA, pVSA, tVSABark, pVSABark, VAI, FCR };
    }

    function targets(k = 1) {
        return BASE.map(v => ({ t: v.t, f1: v.f1 * k, f2: v.f2 * k, r1: v.r1 * k, r2: v.r2 * k }));
    }
    function targetOf(vowel, k = 1) {
        const v = BASE.find(b => b.t === vowel);
        return v ? { t: v.t, f1: v.f1 * k, f2: v.f2 * k, r1: v.r1 * k, r2: v.r2 * k } : null;
    }

    function score(f1, f2, v) {
        const d2 = Math.pow((f1 - v.f1) / v.r1, 2) + Math.pow((f2 - v.f2) / v.r2, 2);
        return 100 * Math.exp(-0.5 * d2);
    }

    /**
     * 推定のまちがいと思われる点を外す。母音の図 (FaceVoice_studio.html の vowelMapPoints) と、母音の点数で、同じきまりを使う
     * (点数に使うのは 2026-12-10 から):
     *  (1) 声の響きとしてありえない値 / (2) となりの時刻 (前後 0.03 秒) の点から大きくはずれた点や、ひとつだけ離れた点 /
     *  (3) 同じ母音の点の集まりから大きくはずれた点 (中央値から、ばらつき (MAD) の 3 倍より遠い点。対数で見る。8 点以上のとき)
     * 中央値は、図で使ってきた形 (並べたときの真ん中。数が偶数のときは、真ん中の2つの大きいほう) のまま
     * @param all   録音全体のフォルマント [{t, F1, F2}] ((2) の、となりの点を探すのに使う)
     * @param cand  調べる点 [{p, v}] (p は all の要素そのもの。v は母音、分からないときは null)
     * @returns 残した点 [{p, v}]
     */
    function reliablePoints(all, cand) {
        const mid = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
        const plausible = (p) => p.F1 >= 150 && p.F1 <= 1400 && p.F2 >= 450 && p.F2 <= 3600 && p.F2 - p.F1 >= 150;
        const sorted = (all || []).filter(p => p && p.F1 > 0 && p.F2 > 0 && plausible(p)).sort((a, b) => a.t - b.t);
        const steady = new Set(sorted.filter((p, i) => {
            const nb = [];
            for (let j = i - 1; j >= 0 && p.t - sorted[j].t <= 0.031; j--) nb.push(sorted[j]);
            for (let j = i + 1; j < sorted.length && sorted[j].t - p.t <= 0.031; j++) nb.push(sorted[j]);
            if (nb.length < 2) return false;
            const m1 = mid(nb.map(q => q.F1)), m2 = mid(nb.map(q => q.F2));
            return Math.abs(Math.log(p.F1 / m1)) <= 0.22 && Math.abs(Math.log(p.F2 / m2)) <= 0.18;
        }));
        const out = [];
        const byV = {};
        for (const x of (cand || [])) if (steady.has(x.p)) (byV[x.v || '-'] = byV[x.v || '-'] || []).push(x);
        for (const [v, xs] of Object.entries(byV)) {
            if (v === '-' || xs.length < 8) { out.push(...xs); continue; }
            const l1 = xs.map(x => Math.log(x.p.F1)), l2 = xs.map(x => Math.log(x.p.F2));
            const c1 = mid(l1), c2 = mid(l2);
            const s1 = Math.max(0.04, 1.4826 * mid(l1.map(y => Math.abs(y - c1))));
            const s2 = Math.max(0.04, 1.4826 * mid(l2.map(y => Math.abs(y - c2))));
            xs.forEach((x, i) => { if (Math.abs(l1[i] - c1) <= 3 * s1 && Math.abs(l2[i] - c2) <= 3 * s2) out.push(x); });
        }
        return out;
    }

    /** 母音ごとの中央値 {あ:{F1,F2}, ...} から声道長の倍率を推定 (3母音以上が必要) */
    function estimateScale(medians) {
        const logs = [];
        for (const v of BASE) {
            const m = medians[v.t];
            if (!m || !(m.F1 > 0) || !(m.F2 > 0)) continue;
            logs.push(Math.log(m.F1 / v.f1), Math.log(m.F2 / v.f2));
        }
        if (logs.length < 6) return null;
        return clamp(Math.exp(mean(logs)), K_MIN, K_MAX);
    }

    /** 母音練習の記録が無いときの目安: 声の高さの中央値から */
    function defaultScaleFromF0(medianHz) {
        if (!(medianHz > 0)) return 1.15;
        if (medianHz < 165) return 1.0;
        if (medianHz < 255) return 1.15;
        return 1.3;
    }

    function polygonArea(pts) {
        // pts: [{x: F2, y: F1}] (順番に一周)
        let a = 0;
        for (let i = 0; i < pts.length; i++) {
            const p = pts[i], q = pts[(i + 1) % pts.length];
            a += p.x * q.y - q.x * p.y;
        }
        return Math.abs(a) / 2;
    }

    /** 5母音すべての中央値があるとき、目標の五角形に対する面積比 (%) */
    function spacePct(medians, k) {
        if (!ORDER.every(v => medians[v] && medians[v].F1 > 0 && medians[v].F2 > 0)) return null;
        const user = polygonArea(ORDER.map(v => ({ x: medians[v].F2, y: medians[v].F1 })));
        const tg = targets(k);
        const ref = polygonArea(ORDER.map(v => { const t = tg.find(x => x.t === v); return { x: t.f2, y: t.f1 }; }));
        return ref > 0 ? 100 * user / ref : null;
    }

    // ---- 個人の倍率の保存 (直近5回の中央値)。同じ端末を別の人が使ったときに気づけるよう、声の高さも残す ----
    const SCALE_KEY = 'fvs_voice_scale_v1';
    // key: 保存する場所。省くと、これまでどおり SCALE_KEY (指導者・研究モードでは、参加者ごとの場所を渡す)
    function loadPersonalScale(key = SCALE_KEY) {
        try {
            const o = JSON.parse(localStorage.getItem(key) || 'null');
            if (o && Array.isArray(o.values) && o.values.length) {
                const items = o.values.map(v => (typeof v === 'number' ? { k: v, f0: null } : v))
                    .filter(v => v && v.k >= K_MIN && v.k <= K_MAX);
                if (items.length) {
                    const f0s = items.map(v => v.f0).filter(x => x > 0);
                    return { k: median(items.map(v => v.k)), n: items.length, f0: f0s.length ? median(f0s) : null };
                }
            }
        } catch (e) { /* 保存できない環境 */ }
        return null;
    }
    function addPersonalScale(k, f0 = null, key = SCALE_KEY) {
        if (!(k >= K_MIN && k <= K_MAX)) return loadPersonalScale(key);
        try {
            let o = JSON.parse(localStorage.getItem(key) || 'null');
            if (!o || typeof o !== 'object' || !Array.isArray(o.values)) o = { values: [] }; // 壊れた保存値は作り直す
            o.values = o.values.concat([{ k, f0: f0 > 0 ? f0 : null }]).slice(-5);
            o.updatedAt = Date.now();
            localStorage.setItem(key, JSON.stringify(o));
        } catch (e) { /* 保存できない環境 */ }
        return loadPersonalScale(key);
    }
    function resetPersonalScale(key = SCALE_KEY) {
        try { localStorage.removeItem(key); } catch (e) { /* noop */ }
    }

    /**
     * ガイド練習1回ぶんを分析する。
     * @param opts.formants    [{t(録音先頭からの秒), F1, F2}] (有声フレームのみ)
     * @param opts.log         [{prompt, startTime, endTime}] (Date.now() 基準)
     * @param opts.audioStartWall 録音先頭サンプルの時刻 (Date.now() 基準)
     * @param opts.formFrames  [{time(Date.now()), v, h, j, r}] 口の形 (0-100)
     * @param opts.k           目標の倍率。null なら今回のデータから推定する
     * @param opts.trimStartMs 提示直後の反応時間として除く長さ (既定 600ms)
     * @param opts.trimEndMs   提示の最後に除く長さ (既定 150ms)
     */
    /**
     * 母音の練習 (2026-12-10 から): 母音ごとの区間で F1・F2 がゆれているときだけ、分析の上限周波数を選び直す
     * (FormantLPC.stabilize)。部屋の響きや雑音で、「お」「う」の F2 の代わりに F3 を拾うのを減らす。
     * ゆれが小さい区間は、録音全体の分析 (formants) のまま。区間は analyzeGuided と同じ (提示から 600 ms 後〜終わりの 150 ms 前)
     * @param opts.formants  録音全体のフォルマント (FormantLPC.track の結果。t は録音の先頭からの秒)
     * @param opts.log, opts.audioStartWall, opts.trimStartMs, opts.trimEndMs  analyzeGuided と同じ
     * @param opts.samples, opts.sampleRate  録音の波形
     * @param opts.isVoiced  (録音の先頭からの秒) => boolean
     * @returns {formants, baseCeilingHz, info: {あ: {ceilingHz, switched, mad0, mad}, ...}}
     *          ceilingHz: その母音の F1・F2 を出した分析の上限周波数 (選び直さなかったときは baseCeilingHz)
     */
    function stabilizeGuided(opts) {
        const LPC = window.FormantLPC;
        let formants = opts.formants || [];
        const x = opts.samples, sr = opts.sampleRate;
        const out = { formants, baseCeilingHz: null, info: {} };
        if (!LPC || !LPC.stabilize || !x || !x.length || !(sr > 0)) return out;
        out.baseCeilingHz = LPC.ceilingOf(sr);
        const log = (opts.log || []).filter(e => e.endTime && BASE.some(b => b.t === e.prompt));
        const t0 = opts.audioStartWall || 0;
        const trimS = opts.trimStartMs != null ? opts.trimStartMs : 600;
        const trimE = opts.trimEndMs != null ? opts.trimEndMs : 150;
        for (const e of log) {
            const a = (e.startTime + trimS - t0) / 1000, b = (e.endTime - trimE - t0) / 1000;
            const from = Math.max(0, Math.floor(a * sr)), to = Math.min(x.length, Math.ceil(b * sr));
            if (!(b > a) || to - from < sr * 0.1) continue;
            const inWin = (p) => p.t >= a && p.t <= b;
            const base = formants.filter(p => inWin(p) && p.F1 > 0 && p.F2 > 0);
            const off = from / sr;
            const st = LPC.stabilize(x.subarray(from, to), sr, base, {
                isVoiced: opts.isVoiced ? (t) => opts.isVoiced(t + off) : null
            });
            // 同じ母音が2回以上あるとき (以前の あえいうえおあお の記録) は、いちばん低い上限を残す
            const prev = out.info[e.prompt];
            if (!prev || st.ceilingHz < prev.ceilingHz) {
                out.info[e.prompt] = { ceilingHz: st.ceilingHz, switched: st.switched || !!(prev && prev.switched), mad0: st.mad0, mad: st.mad };
            } else if (st.switched) prev.switched = true;
            if (st.switched) {
                const repl = st.frames.map(p => Object.assign({}, p, { t: p.t + off })).filter(inWin);
                formants = formants.filter(p => !inWin(p)).concat(repl).sort((p, q) => p.t - q.t);
            }
        }
        out.formants = formants;
        return out;
    }

    function analyzeGuided(opts) {
        const formants = opts.formants || [];
        const log = (opts.log || []).filter(e => e.endTime && BASE.some(b => b.t === e.prompt));
        const t0 = opts.audioStartWall || 0;
        const trimS = opts.trimStartMs != null ? opts.trimStartMs : 600;
        const trimE = opts.trimEndMs != null ? opts.trimEndMs : 150;
        const frames = opts.formFrames || [];

        // 同じ母音が何回か出たとき (以前の あえいうえおあお の記録など) は、その母音の区間をまとめて1つにする。結果は あいうえお の順
        const groups = VOWELS.map(v => ({ v, entries: log.filter(e => e.prompt === v) })).filter(g => g.entries.length);
        const perVowel = groups.map(({ v, entries }) => {
            const wins = entries.map(e => [(e.startTime + trimS - t0) / 1000, (e.endTime - trimE - t0) / 1000]);
            const inWins = (t) => wins.some(([a, b]) => t >= a && t <= b);
            const pts = formants.filter(p => inWins(p.t) && p.F1 > 0 && p.F2 > 0);
            const face = frames.filter(f => entries.some(e => f.time >= e.startTime + trimS && f.time <= e.endTime - trimE));
            // 数のある値だけの平均 (1つもなければ null)
            const avgOf = (k) => { const xs = face.map(f => f[k]).filter(x => typeof x === 'number' && isFinite(x)); return xs.length ? mean(xs) : null; };
            const mouth = face.length >= 3 ? {
                v: mean(face.map(f => f.v)), h: mean(face.map(f => f.h)), hr: avgOf('hr'), // hr: 横の広がり (いつもの口を 0 とした値)
                j: mean(face.map(f => f.j)), r: mean(face.map(f => f.r || 0)),
                // 口の測り方「一人ひとりに合わせる」のときの値 (その人の動ける範囲を 100。横は −100〜+100)。標準の測り方のときは null
                cv: avgOf('cv'), chr: avgOf('chr'), cj: avgOf('cj'), cr: avgOf('cr'),
                n: face.length
            } : null;
            const f3s = pts.map(p => p.F3).filter(x => x > 0);
            const b1s = pts.map(p => p.B1).filter(x => x > 0);
            const b2s = pts.map(p => p.B2).filter(x => x > 0);
            return {
                v, n: pts.length, pts, count: entries.length,
                voicedSec: pts.length * 0.01,
                F1: pts.length ? median(pts.map(p => p.F1)) : null,
                F2: pts.length ? median(pts.map(p => p.F2)) : null,
                F3: f3s.length ? median(f3s) : null,
                B1: b1s.length ? median(b1s) : null,
                B2: b2s.length ? median(b2s) : null,
                F1_sd: pts.length >= 5 ? sd(pts.map(p => p.F1)) : null,
                F2_sd: pts.length >= 5 ? sd(pts.map(p => p.F2)) : null,
                mouth, windows: wins // 録音の先頭からの秒 [はじめ, おわり] (出た回数ぶん)
            };
        });

        const medians = {};
        for (const r of perVowel) if (r.n >= 5) medians[r.v] = { F1: r.F1, F2: r.F2, F3: r.F3 };
        const kSession = estimateScale(medians);
        const k = opts.k || kSession || 1.15;

        // 点数は、推定のまちがいと思われる点を外して出す (母音の図と同じきまり。2026-12-10 から)。
        // 中央値・ばらつき・CSV のフレームは、これまでどおり全部の点。外したあとの点が 5 つ未満のときは、全部の点で出す
        const reliable = reliablePoints(formants, perVowel.flatMap(r => r.pts.map(p => ({ p, v: r.v }))));
        for (const r of perVowel) {
            r.target = targetOf(r.v, k);
            if (r.n >= 5) {
                const kept = reliable.filter(x => x.v === r.v).map(x => x.p);
                const use = kept.length >= 5 ? kept : r.pts;
                r.score = mean(use.map(p => score(p.F1, p.F2, r.target)));
                r.scoreN = use.length; // 点数に使った点の数
                r.dev1 = (r.F1 - r.target.f1) / r.target.r1;
                r.dev2 = (r.F2 - r.target.f2) / r.target.r2;
            } else {
                r.score = null;
            }
        }
        const scored = perVowel.filter(r => r.score != null);
        const spaceMetrics = computeMetrics(medians);
        const result = {
            k, kSession,
            vowels: perVowel,
            overall: scored.length ? mean(scored.map(r => r.score)) : null,
            spacePct: spacePct(medians, k),
            tVSA: spaceMetrics.tVSA,
            pVSA: spaceMetrics.pVSA,
            tVSABark: spaceMetrics.tVSABark,
            pVSABark: spaceMetrics.pVSABark,
            VAI: spaceMetrics.VAI,
            FCR: spaceMetrics.FCR,
            medians
        };
        result.hints = hints(result);
        return result;
    }

    // ---- 助言 ----
    function mouthOf(res, v) {
        const r = res.vowels.find(x => x.v === v);
        return r && r.mouth ? r.mouth : null;
    }
    function avgOf(res, vs, key) {
        const vals = vs.map(v => mouthOf(res, v)).filter(Boolean).map(m => m[key]);
        return vals.length ? mean(vals) : null;
    }

    /**
     * 母音ごとの助言 {v: 文章} を返す。
     * 専門用語 (F1・F2 など) は使わず、口やあごをどう動かすかで伝える。
     * 音の響き (F1 = 口の開き, F2 = 舌の前後・くちびるの丸め) のずれと、
     * 同じ練習の中での口の形の差 (母音どうしの比較) を組み合わせて文を選ぶ。
     */
    function hints(res) {
        const out = {};
        for (const r of res.vowels) {
            if (r.score == null) {
                out[r.v] = '声をうまく見つけられませんでした。同じ母音を、まっすぐのばしてみましょう。';
                continue;
            }
            if (r.score >= 80) {
                out[r.v] = 'よく響いています。この口の形を覚えておきましょう。';
                continue;
            }
            const inside = Math.hypot(r.dev1, r.dev2) <= 1;
            // 真ん中の響き (中央値) だけで見ると高得点なのに、平均の得点が低いときは、のばしている間に響きが動いている
            const centerScore = r.target && r.F1 > 0 && r.F2 > 0 ? score(r.F1, r.F2, r.target) : null;
            if (inside && centerScore != null && centerScore >= 80) {
                out[r.v] = 'ねらいの響きに近いですが、途中で響きがゆれています。口の形を変えずに、まっすぐのばしてみましょう。';
                continue;
            }
            // ねらいの範囲には入っているが、中心からは少しずれているとき
            const lead = inside ? 'ねらいの響きまで、あと少しです。' : '';
            const m = r.mouth;
            const main = Math.abs(r.dev1) >= Math.abs(r.dev2) ? (r.dev1 < 0 ? 'F1low' : 'F1high') : (r.dev2 < 0 ? 'F2low' : 'F2high');
            // 口の形の比較: 'weak' = 口の動きが足りない / 'ok' = 口の形は十分 / null = 顔のデータなし
            const contrast = (key, others, minDiff) => {
                const o = avgOf(res, others, key);
                if (!m || o == null) return null;
                return m[key] - o < minDiff ? 'weak' : 'ok';
            };
            let text = '';
            if (r.v === 'あ' && main === 'F1low') {
                const c = contrast('j', ['え', 'お'], 10);
                if (c === 'weak') text = 'あごの開きが「え」「お」とあまり変わりません。あごをもう少し下げて、口をたてに大きく開けてみましょう。';
                else if (c === 'ok') text = 'あごは開いています。舌の力をぬいて、口の奥を広くするつもりで言ってみましょう。';
                else text = '口の開きが小さめのようです。あごを下げて、口をたてに大きく開けてみましょう。';
            } else if (r.v === 'い' && main === 'F2low') {
                // 口の横の広がりの目盛りを 2026-12-05 に変えた (差は以前の約 2 倍の数で出る)。以前の 8 ポイントにあたる差
                const c = contrast('h', ['う', 'お'], 15);
                if (c === 'weak') text = '口のはしが、あまり横に引けていません。口を横に引いて、にっこりする形で言ってみましょう。';
                else if (c === 'ok') text = '口は横に引けています。舌の前の方を、上あごに近づけるつもりで言ってみましょう。';
                else text = '口を横に引いて、にっこりする形で言ってみましょう。';
            } else if (r.v === 'お' && main === 'F2high') {
                const c = contrast('r', ['い', 'え'], 10);
                if (c === 'weak') text = 'くちびるの丸めが小さめです。くちびるを丸くして、少し前に出してみましょう。';
                else if (c === 'ok') text = 'くちびるは丸くなっています。舌を少し奥に引くつもりで言ってみましょう。';
                else text = 'くちびるを丸くして、少し前に出してみましょう。';
            } else if (r.v === 'う' && main === 'F2high') {
                text = '響きが「い」に近くなっています。くちびるを軽くすぼめるか、舌を少し奥に引いてみましょう。';
            } else if (main === 'F1high' && (r.v === 'い' || r.v === 'う')) {
                text = '口が開きすぎているようです。あごを少し閉じてみましょう。';
            } else if (r.v === 'え' && main === 'F1low') {
                text = '口の開きが小さめです。「い」より少し大きく、口を開けてみましょう。';
            } else if (r.v === 'え' && main === 'F1high') {
                text = '口が開きすぎて「あ」に近くなっています。口を少し閉じてみましょう。';
            } else if (main === 'F2low' && r.v === 'え') {
                text = '口を軽く横に引いて、舌を前に出すつもりで言ってみましょう。';
            } else if (main === 'F1low') {
                text = '口の開きが小さめです。もう少し、口をたてに開けてみましょう。';
            } else if (main === 'F1high') {
                text = '口が開きすぎているようです。口の開きを少し小さくしてみましょう。';
            } else if (main === 'F2low') {
                text = '響きが奥にこもっています。舌を少し前に出すつもりで言ってみましょう。';
            } else {
                text = '響きが前に寄っています。舌を少し奥に引くつもりで言ってみましょう。';
            }
            out[r.v] = lead + text;
        }
        return out;
    }

    // 母音ごとの口の形の手がかり (練習中に表示する)
    const FORM_TIPS = {
        'あ': 'あごを下げて、口をたてに大きく開けます',
        'い': '口を横に引いて、にっこりの形にします',
        'う': 'くちびるを軽くすぼめます',
        'え': '「い」より少し口を開けて、横に引きます',
        'お': 'くちびるを丸くして、たてに開けます'
    };

    /** 得点を記号で表す (ガイド練習中の速報用) */
    function mark(score) {
        if (score == null) return { sym: '–', label: '検出できず' };
        if (score >= 80) return { sym: '◎', label: 'よく響いています' };
        if (score >= 60) return { sym: '○', label: '目標に近いです' };
        return { sym: '△', label: '目標から離れています' };
    }

    // ---- 点数を使わない伝え方 (結果の画面で、点数を出さない設定のときに使う) ----
    // 判定 (good = ◎ / fair = ○ / poor = △) ごとの、状態を表すことば。判定の境目は、画面の側で決める
    const STATE_WORDS = {
        good: 'よく響いています',
        fair: '目標に近いです',
        poor: 'もう少し広げられそうです',
        none: '声を見つけられませんでした'
    };

    /**
     * 前回との違いを、点数を使わずにことばで表す。
     * 測るたびに数点は変わるので、tolerance 点未満の差は「同じくらい」とする
     * @returns {{dir: number, word: string}|null}  dir: 1 = よくなった / 0 = 同じくらい / -1 = ひかえめ
     */
    function compareWord(score, prevScore, tolerance = 3) {
        const isNum = (x) => typeof x === 'number' && isFinite(x);
        if (!isNum(score) || !isNum(prevScore)) return null; // どちらかの記録がないときは、くらべない
        const d = score - prevScore;
        if (Math.abs(d) < tolerance) return { dir: 0, word: '前回と同じくらいです' };
        return d > 0 ? { dir: 1, word: '前回より響きがはっきりしました' } : { dir: -1, word: '前回より少しひかえめです' };
    }

    return {
        BASE, ORDER, PRACTICE_ORDER, VOWELS, VOICE_TYPES, FORM_TIPS, STATE_WORDS,
        targets, targetOf, score, reliablePoints, estimateScale, defaultScaleFromF0, spacePct, polygonArea,
        toBark, computeMetrics,
        loadPersonalScale, addPersonalScale, resetPersonalScale,
        analyzeGuided, stabilizeGuided, hints, mark, compareWord
    };
})();
