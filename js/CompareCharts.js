/**
 * CompareCharts.js
 * 抑揚ガイド描画・2テイク重ね合わせ比較チャート（母音五角形 / LTAS / ピッチ）および差分テーブル生成。
 * Exported as global object for non-module usage
 */
window.CompareCharts = (function () {
    'use strict';

    const CHART_FONT = '"Noto Sans JP", sans-serif';

    const cssVar = (name) => {
        try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) { return ''; }
    };

    function hexToRgb(hex) {
        const m = String(hex || '#0d9488').replace('#', '');
        const n = m.length === 3 ? m.split('').map(c => c + c).join('') : m.padEnd(6, '0').slice(0, 6);
        return {
            r: parseInt(n.slice(0, 2), 16) || 0,
            g: parseInt(n.slice(2, 4), 16) || 0,
            b: parseInt(n.slice(4, 6), 16) || 0
        };
    }

    const rgba = (hex, a) => {
        const { r, g, b } = hexToRgb(hex);
        return `rgba(${r}, ${g}, ${b}, ${a})`;
    };

    function palette() {
        return {
            grid: cssVar('--chart-grid') || 'rgba(128,128,128,0.18)',
            text: cssVar('--chart-text') || '#5a6672',
            frame: cssVar('--chart-frame') || 'rgba(128,128,128,0.3)',
            line: cssVar('--chart-line') || '#0d9488',
            info: cssVar('--info') || '#2563eb',
            pitch: cssVar('--chart-pitch') || '#059669',
            mouth: cssVar('--chart-mouth') || '#d97706',
            pink: cssVar('--chart-pink') || '#db2777',
            muted: cssVar('--muted') || '#64748b',
            surface: cssVar('--surface') || '#ffffff'
        };
    }

    function fitCanvas(canvas) {
        if (!canvas) return false;
        const rect = canvas.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) return false;
        const dpr = window.devicePixelRatio || 1;
        const w = Math.round(rect.width * dpr);
        const h = Math.round(rect.height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        return true;
    }

    function setupCtx(canvas, zoom = 1.1) {
        const dpr = window.devicePixelRatio || 1;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
        return { ctx, W: canvas.width / dpr / zoom, H: canvas.height / dpr / zoom };
    }

    function drawEmpty(ctx, W, H, P, lines) {
        ctx.fillStyle = P.muted;
        ctx.textAlign = 'center';
        lines.forEach((line, i) => {
            ctx.font = (i === 0 ? '13px ' : '11px ') + CHART_FONT;
            ctx.fillText(line, W / 2, H / 2 - (lines.length - 1) * 9 + i * 18);
        });
    }

    /**
     * 抑揚ガイド（リアルタイム & 結果兼用）
     * @param tracePoints [{u: 0..1, st: semitone}]
     * @param options.liveSt  いまの声の高さ (半音)。練習を始める前に、左はしに点で出す (null なら出さない)
     * @param options.legend  'check' のときは、見出しを「いまの声」の説明にする
     * @param options.countdown  始まるまでの秒 (3・2・1)。グラフの上に大きく出す (null なら出さない)
     * @param options.level  マイクの入力のようす { db (dBFS), active (声を出しているか), rec (録音中か) }。右上に棒で出す
     *   pattern.labels ([{text, u}]) があれば、横軸の下に、ことばの音を出す
     */
    function drawPitchGuide(canvas, pattern, elapsedRatio, tracePoints, options = {}) {
        if (!canvas || !pattern || !fitCanvas(canvas)) return;
        // onDark: 練習中の黒い枠の上に描くとき。明るいテーマでも、暗い背景で読める色にする
        const P = options.onDark
            ? { grid: 'rgba(255,255,255,0.20)', text: '#e2e8f0', frame: 'rgba(255,255,255,0.32)', line: '#2dd4bf', mouth: '#fbbf24', pink: '#f9a8d4', muted: '#cbd5e1' }
            : palette();
        const { ctx, W, H } = setupCtx(canvas, options.zoom || 1.05);
        const m = { top: 22, right: 14, bottom: 24, left: 38 };
        const gw = W - m.left - m.right, gh = H - m.top - m.bottom;
        ctx.clearRect(0, 0, W, H);

        const yMin = -6, yMax = 8;
        const xOf = (u) => m.left + Math.max(0, Math.min(1, u)) * gw;
        const yOf = (st) => m.top + gh - ((Math.max(yMin, Math.min(yMax, st)) - yMin) / (yMax - yMin)) * gh;

        // グリッド
        ctx.strokeStyle = P.grid;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'right';
        for (const s of [-4, 0, 4, 8]) {
            const y = yOf(s);
            ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
            ctx.fillText((s > 0 ? '+' : '') + s, m.left - 4, y + 3);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        // 基準 0半音線
        ctx.beginPath();
        ctx.strokeStyle = rgba(P.muted, 0.4);
        ctx.setLineDash([4, 4]);
        ctx.moveTo(m.left, yOf(0)); ctx.lineTo(m.left + gw, yOf(0));
        ctx.stroke();
        ctx.setLineDash([]);

        // 目標帯 (bandSt)。ことばの形は、短い間に高さが変わるので、細かく区切って描く
        const steps = 120;
        const band = pattern.bandSt || 1.8;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const y = yOf(pattern.fn(u) + band);
            if (i === 0) ctx.moveTo(xOf(u), y); else ctx.lineTo(xOf(u), y);
        }
        for (let i = steps; i >= 0; i--) {
            const u = i / steps;
            ctx.lineTo(xOf(u), yOf(pattern.fn(u) - band));
        }
        ctx.closePath();
        ctx.fillStyle = rgba(P.line, 0.16);
        ctx.fill();

        // 目標中心線
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) {
            const u = i / steps;
            const y = yOf(pattern.fn(u));
            if (i === 0) ctx.moveTo(xOf(u), y); else ctx.lineTo(xOf(u), y);
        }
        ctx.strokeStyle = rgba(P.line, 0.65);
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 現在位置ライン (ライブ時)
        if (elapsedRatio != null && elapsedRatio >= 0 && elapsedRatio <= 1) {
            const cx = xOf(elapsedRatio);
            ctx.beginPath();
            ctx.strokeStyle = P.mouth;
            ctx.lineWidth = 1.5;
            ctx.moveTo(cx, m.top);
            ctx.lineTo(cx, m.top + gh);
            ctx.stroke();
        }

        // 自分の声の軌跡
        if (tracePoints && tracePoints.length) {
            ctx.beginPath();
            ctx.strokeStyle = P.pink;
            ctx.lineWidth = 2.4;
            let started = false, lastU = -1, lastSt = 0;
            for (const pt of tracePoints) {
                if (pt.st == null || !isFinite(pt.st)) { started = false; continue; }
                if (started && (pt.u - lastU > 0.08 || Math.abs(pt.st - lastSt) > 6)) started = false;
                const x = xOf(pt.u), y = yOf(pt.st);
                if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
                lastU = pt.u;
                lastSt = pt.st;
            }
            ctx.stroke();
        }

        // いまの声の高さ (はじめる前に確かめるとき)。左はしの点と、同じ高さの横線
        if (options.liveSt != null && isFinite(options.liveSt)) {
            const y = yOf(options.liveSt);
            ctx.beginPath();
            ctx.strokeStyle = rgba(P.pink, 0.55);
            ctx.lineWidth = 1.2;
            ctx.setLineDash([3, 3]);
            ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.fillStyle = P.pink;
            ctx.arc(m.left + 1, y, 6, 0, Math.PI * 2);
            ctx.fill();
        }

        // マイクの入力のようす (右上)。録音しているときは「● 録音中」、確かめているときは「マイク」
        let meterW = 0;
        if (options.level) {
            const lv = options.level;
            const barW = 44, barH = 6, y = m.top - 12;
            const xr = W - m.right;
            ctx.font = '10px ' + CHART_FONT;
            const label = lv.rec ? '● 録音中' : 'マイク';
            const tw = ctx.measureText(label).width;
            const frac = Math.max(0, Math.min(1, ((lv.db == null ? -120 : lv.db) + 75) / 60));
            ctx.fillStyle = options.onDark ? 'rgba(255,255,255,0.16)' : 'rgba(128,128,128,0.2)';
            ctx.fillRect(xr - barW, y, barW, barH);
            ctx.fillStyle = lv.active ? P.line : P.muted;
            ctx.fillRect(xr - barW, y, Math.max(lv.db == null ? 0 : 2, barW * frac), barH);
            ctx.fillStyle = lv.rec ? (options.onDark ? '#fca5a5' : '#dc2626') : P.text;
            ctx.textAlign = 'right';
            ctx.fillText(label, xr - barW - 5, y + barH + 1);
            meterW = barW + 5 + tw + 10;
        }

        // 見出し
        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'left';
        // 幅に入る、いちばん長い説明を使う
        const legends = options.legend === 'check'
            ? ['緑の帯: お手本の高さ　ピンクの点: いまの声（半音）', '緑: お手本　ピンクの点: いまの声', '緑: お手本 / ピンク: 声']
            : ['緑の帯: 目標の高さ　ピンク: あなたの声（半音）', '緑: 目標　ピンク: あなたの声', '緑: 目標 / ピンク: 声'];
        ctx.fillText(legends.find(t => ctx.measureText(t).width <= W - m.left - 4 - meterW) || legends[legends.length - 1], m.left + 2, m.top - 7);
        if (pattern.labels && pattern.labels.length) {
            // ことばの音 (または、ことば・音の名前) を、その位置に出す。数が多いとき (音の階段の13音) は、小さい字にする
            ctx.font = (pattern.labels.length > 9 ? '9px ' : '11px ') + CHART_FONT;
            ctx.textAlign = 'center';
            for (const lb of pattern.labels) {
                const w = ctx.measureText(lb.text).width;
                const x = Math.max(m.left + w / 2, Math.min(m.left + gw - w / 2, xOf(lb.u)));
                ctx.fillText(lb.text, x, m.top + gh + 15);
            }
        } else {
            ctx.textAlign = 'left';
            ctx.fillText('はじめ', m.left, m.top + gh + 14);
            ctx.textAlign = 'right';
            ctx.fillText('おわり', m.left + gw, m.top + gh + 14);
        }

        ctx.strokeStyle = P.frame;
        ctx.lineWidth = 1;
        ctx.strokeRect(m.left, m.top, gw, gh);

        // 始まるまでの 3・2・1 は、グラフの上に大きく出す (グラフを見ながら待てるように)
        if (options.countdown != null && options.countdown > 0) {
            ctx.fillStyle = options.onDark ? 'rgba(12, 15, 19, 0.62)' : 'rgba(255, 255, 255, 0.72)';
            ctx.fillRect(m.left + 1, m.top + 1, gw - 2, gh - 2);
            const cx = m.left + gw / 2, cy = m.top + gh / 2;
            const big = Math.max(22, Math.min(52, gh * 0.5));
            ctx.textAlign = 'center';
            ctx.fillStyle = options.onDark ? '#fbbf24' : P.mouth;
            ctx.font = `bold ${Math.round(big)}px ${CHART_FONT}`;
            ctx.fillText(String(options.countdown), cx, cy + big * 0.18);
            ctx.font = '12px ' + CHART_FONT;
            ctx.fillStyle = options.onDark ? '#f8fafc' : P.text;
            ctx.fillText(`あと${options.countdown}秒で始まります`, cx, Math.min(m.top + gh - 6, cy + big * 0.18 + 18));
        }
    }

    /**
     * 2テイクの母音空間（五角形）重ね描き
     */
    function drawVowelOverlay(canvas, mediansA, mediansB, options = {}) {
        if (!canvas || !fitCanvas(canvas)) return;
        const P = palette();
        const { ctx, W, H } = setupCtx(canvas, options.zoom || 1.1);
        const m = { top: 26, right: 14, bottom: 36, left: 42 };
        const gw = W - m.left - m.right, gh = H - m.top - m.bottom;
        ctx.clearRect(0, 0, W, H);

        if (!mediansA && !mediansB) {
            drawEmpty(ctx, W, H, P, ['母音データがありません']);
            return;
        }
        const k = options.k || 1.1;
        const f1Min = 150, f1Max = Math.max(1100, Math.ceil((930 * k + 120) / 100) * 100);
        const f2Min = 550, f2Max = Math.max(3100, Math.ceil((2750 * k + 200) / 100) * 100);
        const xOf = (f2) => m.left + (f2Max - f2) / (f2Max - f2Min) * gw;
        const yOf = (f1) => m.top + (f1 - f1Min) / (f1Max - f1Min) * gh;

        // グリッド
        ctx.strokeStyle = P.grid;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'right';
        for (let f1 = 200; f1 < f1Max; f1 += 200) {
            const y = yOf(f1);
            ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
            ctx.fillText(f1, m.left - 4, y + 3);
        }
        ctx.textAlign = 'center';
        for (let f2 = 1000; f2 < f2Max; f2 += 500) {
            const x = xOf(f2);
            ctx.moveTo(x, m.top); ctx.lineTo(x, m.top + gh);
            ctx.fillText(f2, x, m.top + gh + 13);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        const order = window.VowelCoach ? window.VowelCoach.ORDER : ['い', 'え', 'あ', 'お', 'う'];
        // 目標五角形
        if (window.VowelCoach) {
            const tgs = window.VowelCoach.targets(k);
            ctx.beginPath();
            order.forEach((v, i) => {
                const t = tgs.find(x => x.t === v);
                if (i === 0) ctx.moveTo(xOf(t.f2), yOf(t.f1));
                else ctx.lineTo(xOf(t.f2), yOf(t.f1));
            });
            ctx.closePath();
            ctx.strokeStyle = rgba(P.muted, 0.35);
            ctx.setLineDash([3, 3]);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.setLineDash([]);
        }

        const drawSeries = (med, color, dashed, labelKey) => {
            if (!med) return;
            const pts = order.filter(v => med[v] && med[v].F1 > 0 && med[v].F2 > 0);
            if (pts.length >= 3) {
                ctx.beginPath();
                pts.forEach((v, i) => {
                    const x = xOf(med[v].F2), y = yOf(med[v].F1);
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
                ctx.closePath();
                ctx.fillStyle = rgba(color, dashed ? 0.06 : 0.12);
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = dashed ? 2 : 2.5;
                ctx.setLineDash(dashed ? [5, 4] : []);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            for (const v of pts) {
                const x = xOf(med[v].F2), y = yOf(med[v].F1);
                ctx.beginPath();
                ctx.arc(x, y, dashed ? 4 : 5, 0, 2 * Math.PI);
                ctx.fillStyle = dashed ? P.surface : color;
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.6;
                ctx.stroke();
                if (!dashed || !mediansB || !mediansB[v]) {
                    ctx.fillStyle = P.text;
                    ctx.font = 'bold 10px ' + CHART_FONT;
                    ctx.textAlign = 'center';
                    ctx.fillText(v, x, y - 8);
                }
            }
        };

        drawSeries(mediansA, P.info, true, 'A');
        drawSeries(mediansB, P.line, false, 'B');

        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'left';
        ctx.fillStyle = P.info;
        ctx.fillText(`-- ${options.labelA || '基準 (A)'}`, m.left + 4, m.top - 7);
        ctx.fillStyle = P.line;
        ctx.fillText(`━ ${options.labelB || '比較 (B)'}`, m.left + Math.min(gw * 0.45, 130), m.top - 7);
        ctx.fillStyle = P.text;
        ctx.textAlign = 'right';
        ctx.fillText('← 前舌 (F2 Hz) 奥舌 →', W - m.right, H - 5);

        ctx.strokeStyle = P.frame;
        ctx.lineWidth = 1;
        ctx.strokeRect(m.left, m.top, gw, gh);
    }

    /** 生LTASまたは64点配列を 0..8kHz の64点 dB 配列に正規化 */
    function toBins64(src) {
        if (!src) return null;
        if (Array.isArray(src) && src.length === 64 && typeof src[0] === 'number') return src;
        if (src.ltas && src.sampleRate) {
            const ltas = src.ltas;
            const nyq = src.sampleRate / 2;
            const binHz = nyq / ltas.length;
            const nUse = Math.max(2, Math.min(ltas.length, Math.floor(Math.min(8000, nyq) / binHz)));
            let maxV = 0;
            for (let i = 0; i < nUse; i++) if (ltas[i] > maxV) maxV = ltas[i];
            if (!(maxV > 1e-9)) return null;
            const out = new Array(64);
            for (let b = 0; b < 64; b++) {
                const f0 = (b / 64) * 8000, f1 = ((b + 1) / 64) * 8000;
                if (f0 >= nyq) { out[b] = -60; continue; }
                const k0 = Math.max(0, Math.floor(f0 / binHz));
                const k1 = Math.min(ltas.length - 1, Math.max(k0, Math.floor(Math.min(f1, nyq) / binHz)));
                let sum = 0, c = 0;
                for (let k = k0; k <= k1; k++) { sum += ltas[k]; c++; }
                out[b] = Math.max(-60, Math.min(0, 20 * Math.log10(((c ? sum / c : 0) + 1e-9) / maxV)));
            }
            return out;
        }
        return null;
    }

    /**
     * 2テイクの LTAS（0–8kHz）重ね描き
     */
    function drawLtasOverlay(canvas, srcA, srcB, options = {}) {
        if (!canvas || !fitCanvas(canvas)) return;
        const P = palette();
        const { ctx, W, H } = setupCtx(canvas, options.zoom || 1.1);
        const m = { top: 26, right: 14, bottom: 32, left: 40 };
        const gw = W - m.left - m.right, gh = H - m.top - m.bottom;
        ctx.clearRect(0, 0, W, H);

        const binsA = toBins64(srcA);
        const binsB = toBins64(srcB);
        if (!binsA && !binsB) {
            drawEmpty(ctx, W, H, P, ['スペクトル比較データがありません']);
            return;
        }
        const xOf = (f) => m.left + (f / 8000) * gw;
        const yOf = (db) => m.top + (1 - (Math.max(-60, Math.min(0, db)) + 60) / 60) * gh;

        // 2-4kHz (共鳴・響き) / 4-8kHz (高域) ハイライト
        if (options.highlightResonance) {
            ctx.fillStyle = rgba(P.mouth, 0.12);
            ctx.fillRect(xOf(2000), m.top, xOf(4000) - xOf(2000), gh);
            ctx.fillStyle = P.mouth;
            ctx.font = '10px ' + CHART_FONT;
            ctx.textAlign = 'center';
            ctx.fillText(options.plain ? '響きの帯域' : '2–4 kHz', (xOf(2000) + xOf(4000)) / 2, m.top + 12);
        }

        ctx.strokeStyle = P.grid;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'center';
        for (let f = 1000; f < 8000; f += 1000) {
            const x = xOf(f);
            ctx.moveTo(x, m.top); ctx.lineTo(x, m.top + gh);
            ctx.fillText((f / 1000) + 'k', x, m.top + gh + 13);
        }
        ctx.textAlign = 'right';
        for (let db = 0; db >= -60; db -= 20) {
            const y = yOf(db);
            ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
            ctx.fillText(db, m.left - 4, y + 3);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        const drawLine = (bins, color, dashed) => {
            if (!bins) return;
            ctx.beginPath();
            for (let i = 0; i < bins.length; i++) {
                const f = ((i + 0.5) / 64) * 8000;
                const x = xOf(f), y = yOf(bins[i]);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.setLineDash(dashed ? [5, 4] : []);
            ctx.stroke();
            ctx.setLineDash([]);
        };
        drawLine(binsA, P.info, true);
        drawLine(binsB, P.line, false);

        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'left';
        ctx.fillStyle = P.info;
        ctx.fillText(`-- ${options.labelA || '基準 (A)'}`, m.left + 4, m.top - 7);
        ctx.fillStyle = P.line;
        ctx.fillText(`━ ${options.labelB || '比較 (B)'}`, m.left + Math.min(gw * 0.45, 130), m.top - 7);
        ctx.fillStyle = P.text;
        ctx.textAlign = 'right';
        ctx.fillText('周波数 (Hz)', W - m.right, H - 4);

        ctx.strokeStyle = P.frame;
        ctx.lineWidth = 1;
        ctx.strokeRect(m.left, m.top, gw, gh);
    }

    /**
     * 2テイクのピッチ比較（時系列があれば正規化時間軸で重ね描き、無ければp10-p50-p90帯で比較）
     */
    function drawPitchOverlay(canvas, pitchDataA, pitchDataB, options = {}) {
        if (!canvas || !fitCanvas(canvas)) return;
        const P = palette();
        const { ctx, W, H } = setupCtx(canvas, options.zoom || 1.1);
        const m = { top: 26, right: 14, bottom: 26, left: 42 };
        const gw = W - m.left - m.right, gh = H - m.top - m.bottom;
        ctx.clearRect(0, 0, W, H);

        const hasSeriesA = pitchDataA && Array.isArray(pitchDataA.series) && pitchDataA.series.length > 0 && pitchDataA.dur > 0;
        const hasSeriesB = pitchDataB && Array.isArray(pitchDataB.series) && pitchDataB.series.length > 0 && pitchDataB.dur > 0;

        if (hasSeriesA && hasSeriesB) {
            const CONF_MIN = 0.5;
            const voicedOf = (arr) => arr.filter(p => p.hz > 0 && p.confidence >= CONF_MIN);
            const vA = voicedOf(pitchDataA.series), vB = voicedOf(pitchDataB.series);
            if (vA.length < 3 && vB.length < 3) {
                drawEmpty(ctx, W, H, P, ['ピッチを検出できませんでした']);
                return;
            }
            const med = (arr) => {
                if (!arr.length) return 180;
                const s = arr.map(p => p.hz).sort((a, b) => a - b);
                return s[Math.floor(s.length / 2)];
            };
            const refHz = options.sharedRef ? med(vA.concat(vB)) : null;
            const refA = refHz || med(vA), refB = refHz || med(vB);
            const yLim = 10;
            const xOf = (u) => m.left + Math.max(0, Math.min(1, u)) * gw;
            const yOf = (st) => m.top + gh / 2 - (Math.max(-yLim, Math.min(yLim, st)) / yLim) * (gh / 2);

            ctx.strokeStyle = P.grid;
            ctx.setLineDash([2, 4]);
            ctx.beginPath();
            ctx.fillStyle = P.text;
            ctx.font = '10px ' + CHART_FONT;
            ctx.textAlign = 'right';
            for (const s of [-8, -4, 0, 4, 8]) {
                const y = yOf(s);
                ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
                ctx.fillText((s > 0 ? '+' : '') + s, m.left - 4, y + 3);
            }
            ctx.stroke();
            ctx.setLineDash([]);

            const drawCurve = (series, dur, ref, color, dashed) => {
                ctx.beginPath();
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.setLineDash(dashed ? [5, 4] : []);
                let started = false, lastT = -1, lastSt = 0;
                for (const p of series) {
                    if (!(p.hz > 0 && p.confidence >= CONF_MIN)) { started = false; continue; }
                    const st = 12 * Math.log2(p.hz / ref);
                    if (started && (p.t - lastT > 0.3 || Math.abs(st - lastSt) > 6)) started = false;
                    const x = xOf(p.t / dur), y = yOf(st);
                    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
                    lastT = p.t; lastSt = st;
                }
                ctx.stroke();
                ctx.setLineDash([]);
            };
            drawCurve(pitchDataA.series, pitchDataA.dur, refA, P.info, true);
            drawCurve(pitchDataB.series, pitchDataB.dur, refB, P.line, false);

            ctx.font = '10px ' + CHART_FONT;
            ctx.textAlign = 'left';
            ctx.fillStyle = P.info;
            ctx.fillText(`-- ${options.labelA || 'Take 1'}`, m.left + 4, m.top - 7);
            ctx.fillStyle = P.line;
            ctx.fillText(`━ ${options.labelB || 'Take 2'}`, m.left + Math.min(gw * 0.45, 130), m.top - 7);
            ctx.fillStyle = P.text;
            ctx.fillText('0%', m.left, m.top + gh + 14);
            ctx.textAlign = 'right';
            ctx.fillText('100%（経過割合・半音）', m.left + gw, m.top + gh + 14);
            ctx.strokeStyle = P.frame;
            ctx.lineWidth = 1;
            ctx.strokeRect(m.left, m.top, gw, gh);
            return;
        }

        // サマリー比較 (p10-p50-p90 レンジ)
        const sA = pitchDataA && pitchDataA.summary;
        const sB = pitchDataB && pitchDataB.summary;
        const validA = sA && sA.medianHz > 0;
        const validB = sB && sB.medianHz > 0;
        if (!validA && !validB) {
            drawEmpty(ctx, W, H, P, ['ピッチ比較データがありません']);
            return;
        }
        const vals = [];
        for (const s of [sA, sB]) {
            if (!s) continue;
            if (s.p10Hz > 0) vals.push(s.p10Hz);
            if (s.medianHz > 0) vals.push(s.medianHz);
            if (s.p90Hz > 0) vals.push(s.p90Hz);
        }
        const lo = Math.max(50, Math.floor((Math.min(...vals) * 0.85) / 10) * 10);
        const hi = Math.ceil((Math.max(...vals) * 1.15) / 10) * 10;
        const yOf = (hz) => m.top + gh - ((Math.max(lo, Math.min(hi, hz)) - lo) / Math.max(10, hi - lo)) * gh;

        ctx.strokeStyle = P.grid;
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'right';
        for (let i = 0; i <= 2; i++) {
            const v = lo + (hi - lo) * i / 2;
            const y = yOf(v);
            ctx.moveTo(m.left, y); ctx.lineTo(m.left + gw, y);
            ctx.fillText(v.toFixed(0), m.left - 4, y + 3);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        const drawBox = (cx, s, color, label) => {
            if (!s || !(s.medianHz > 0)) return;
            const yMed = yOf(s.medianHz);
            if (s.p10Hz > 0 && s.p90Hz > 0) {
                const y10 = yOf(s.p10Hz), y90 = yOf(s.p90Hz);
                ctx.fillStyle = rgba(color, 0.2);
                ctx.fillRect(cx - 20, y90, 40, Math.max(2, y10 - y90));
                ctx.strokeStyle = color;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(cx - 20, y90, 40, Math.max(2, y10 - y90));
            }
            ctx.beginPath();
            ctx.strokeStyle = color;
            ctx.lineWidth = 3;
            ctx.moveTo(cx - 24, yMed); ctx.lineTo(cx + 24, yMed);
            ctx.stroke();
            ctx.fillStyle = P.text;
            ctx.font = '11px ' + CHART_FONT;
            ctx.textAlign = 'center';
            ctx.fillText(label, cx, m.top + gh + 15);
            ctx.fillText(`${s.medianHz.toFixed(0)}Hz` + (s.semitoneRange != null ? ` (${s.semitoneRange.toFixed(1)}st)` : ''), cx, m.top + 12);
        };
        drawBox(m.left + gw * 0.3, sA, P.info, options.labelA || '基準 (A)');
        drawBox(m.left + gw * 0.7, sB, P.line, options.labelB || '比較 (B)');

        ctx.fillStyle = P.text;
        ctx.font = '10px ' + CHART_FONT;
        ctx.textAlign = 'left';
        ctx.fillText('F0 中央値と 10–90%幅 (Hz)', m.left + 4, m.top - 7);
        ctx.strokeStyle = P.frame;
        ctx.lineWidth = 1;
        ctx.strokeRect(m.left, m.top, gw, gh);
    }

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    /**
     * 2テイク（履歴レコード互換オブジェクト）の数値差分テーブル HTML を生成
     */
    function buildDiffTableHtml(recA, recB, opts = {}) {
        const specs = [
            ['semitoneRange', 'F0 変動幅（抑揚）', 1, '半音'],
            ['medianHz', 'F0 中央値', 0, 'Hz'],
            ['f0SdSt', 'F0 標準偏差', 2, '半音'],
            // 話す速さは、記録では1分あたり。表では1秒あたりにして出す (5つめ: 記録の値に掛ける数)
            ['moraPerMin', '発話速度', 1, 'モーラ/秒', 1 / 60],
            ['articRate', '調音速度', 1, 'モーラ/秒', 1 / 60],
            ['tailDeltaDb', '語尾レベル変化', 1, 'dB'],
            ['centroid', 'スペクトル重心', 0, 'Hz'],
            ['alphaRatioDb', 'α ratio (1-5k/50-1k)', 1, 'dB'],
            ['singersBandDb', '響き帯域比 (2-4kHz)', 1, 'dB'],
            ['highBand4to8kDb', '高域エネルギー比 (4-8kHz)', 1, 'dB'],
            ['rmsRangeDb', '音量幅 (p90-p10)', 1, 'dB'],
            ['modDepthDb', '音量変調深さ', 1, 'dB'],
            ['hnrDb', 'HNR（調波対雑音比）', 1, 'dB'],
            ['vowelSpacePct', '母音空間面積比', 0, '%'],
            ['tVSA', 'tVSA (三角形面積)', 0, 'Hz²'],
            ['pVSA', 'pVSA (五角形面積)', 0, 'Hz²'],
            ['vai', 'VAI', 3, ''],
            ['fcr', 'FCR', 3, ''],
            ['avgV', '口のたて開き平均', 0, '%'],
            ['rangeV', '口のたて可動域', 0, '%'],
            ['avgJ', 'あごの開き平均', 0, '%'],
            ['rangeJ', 'あごの可動域', 0, '%'],
            ['avgH', '口の横広がり平均', 0, '%'],
            ['avgHRel', '口の横広がり（いつもの口との差）', 0, ''],
            ['rangeH', '口の横可動域', 0, '%'],
            ['avgR', 'くちびるの丸め平均', 0, '%'],
            ['inBandPct', '目標帯の中の割合（なぞり）', 0, '%'],
            ['traceShapeR', 'お手本との形の相関（ことばのなぞり）', 2, ''],
            ['traceKeySt', '決め手の動き（ことばのなぞり）', 1, '半音'],
            ['noteHitPct', '高さが合っていた音の割合（音の階段・歌）', 0, '%'],
            ['noteErrSt', '音の高さのずれの平均（音の階段・歌）', 2, '半音'],
            ['humGapSec', '声のとぎれの最長（ハミング）', 2, '秒'],
            ['humClosedV', '「んー」の口のたての開き（ハミング）', 0, '%'],
            ['humOpenV', '「あー」の口のたての開き（ハミング）', 0, '%'],
            ['breathBestSec', '息を吐いた時間の最長（呼吸・自己申告）', 1, '秒'],
            ['mouthZonePct', '目安の枠に入っていた割合（口の形）', 0, '%'],
            // 口の測り方「一人ひとりに合わせる」で練習したときの値 (その人の動ける範囲を 100)
            ['avgVc', '口のたて開き平均（その人の範囲を100）', 0, '%'],
            ['avgJc', 'あごの開き平均（その人の範囲を100）', 0, '%'],
            ['avgHc', '口の横広がり（その人の範囲、−100〜+100）', 0, ''],
            ['avgRc', 'くちびるの丸め平均（その人の範囲を100）', 0, '%'],
            ['rangeC', '口の動きの大きさ（その人の範囲を100）', 0, '%']
        ];
        const rows = [];
        for (const [key, label, dec, unit, scale] of specs) {
            const k = scale || 1;
            const va = recA && typeof recA[key] === 'number' ? recA[key] * k : null;
            const vb = recB && typeof recB[key] === 'number' ? recB[key] * k : null;
            const okA = typeof va === 'number' && isFinite(va);
            const okB = typeof vb === 'number' && isFinite(vb);
            if (!okA && !okB) continue;
            const fmt = (v) => (typeof v === 'number' && isFinite(v) ? `${v.toFixed(dec)}${unit ? ' ' + unit : ''}` : '–');
            let delta = '–';
            if (okA && okB) {
                const d = vb - va;
                const sign = Math.abs(d) < 0.5 * Math.pow(10, -dec) ? '±0' : (d > 0 ? '+' : '') + d.toFixed(dec);
                delta = `${sign}${unit ? ' ' + unit : ''}`;
            }
            rows.push(`<tr><td>${esc(label)}</td><td class="num">${esc(fmt(va))}</td><td class="num">${esc(fmt(vb))}</td><td class="num delta">${esc(delta)}</td></tr>`);
        }
        if (!rows.length) return '<p class="sheet-note">比較できる数値がまだありません。</p>';
        return `<div class="compare-table-wrap"><table class="compare-table"><thead><tr><th>指標</th><th>${esc(opts.labelA || '基準 (A)')}</th><th>${esc(opts.labelB || '比較 (B)')}</th><th>差 (B − A)</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    }

    return {
        drawPitchGuide,
        drawVowelOverlay,
        drawLtasOverlay,
        drawPitchOverlay,
        buildDiffTableHtml
    };
})();
