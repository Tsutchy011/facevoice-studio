/**
 * ResultShot.js
 * 結果の画面の一部 (結果のまとめ・くわしい結果) を、画像 (PNG) にする (2026-12-09 から)。
 *  - 画面を絵にする道具 html2canvas (1.4.1, MIT License) は、はじめて使うときに jsDelivr から読み込む。
 *    中身が変わっていないことを integrity (SHA-256) で確かめる。
 *  - 画像は、この端末の中で作るだけで、どこにも送らない。
 * Exported as global object for non-module usage:
 *   window.ResultShot = { load(), capture(el, opts), fileName(kind, date), save(blob, name, opts) }
 */
window.ResultShot = (function () {
    'use strict';

    const SRC = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
    const SRI = 'sha256-6H5VB5QyLldKH9oMFUmjxw2uWpPZETQXpCkBaDjquMs=';
    // iPhone・iPad の Safari で作れる絵の大きさ (約 1677万画素) を超えないようにする
    const MAX_PIXELS = 16000000;
    const MARK = 'data-shot-target';
    let loading = null;

    /** html2canvas を読み込む (2回目からは、読み込んだものを使う) */
    function load() {
        if (typeof window.html2canvas === 'function') return Promise.resolve(window.html2canvas);
        if (loading) return loading;
        loading = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = SRC;
            s.integrity = SRI;
            s.crossOrigin = 'anonymous';
            s.async = true;
            s.onload = () => (typeof window.html2canvas === 'function'
                ? resolve(window.html2canvas) : reject(new Error('html2canvas を読み込めませんでした')));
            s.onerror = () => { s.remove(); reject(new Error('html2canvas を読み込めませんでした')); };
            document.head.appendChild(s);
        }).catch((e) => { loading = null; throw e; });
        return loading;
    }

    /**
     * el (画面の一部) を絵にして、PNG の Blob を返す。
     *  opts.hide:       絵に入れない要素のセレクタ (ボタン・再生の部品など)
     *  opts.header:     いちばん上に入れる行 (文字列の配列。1行目は太く)
     *  opts.background: 背景の色 (テーマの色)
     *  opts.pad:        まわりの余白 (px)。中身の幅は変えずに、外側に足す (グラフが細くならないように)
     *  opts.prepare(el, doc): 写し (clone) の el を書きかえる
     */
    async function capture(el, opts = {}) {
        const h2c = await load();
        const rect = el.getBoundingClientRect();
        const pad = opts.pad || 0;
        const area = Math.max(1, rect.width + pad * 2) * Math.max(1, rect.height + pad * 2 + 80);
        // くっきり見えるように 2倍で描く。大きすぎるときは、上限におさまるように小さくする
        const scale = Math.max(0.5, Math.min(2, Math.sqrt(MAX_PIXELS / area)));
        el.setAttribute(MARK, '1');
        let canvas;
        try {
            canvas = await h2c(el, {
                backgroundColor: opts.background || null,
                scale,
                logging: false,
                onclone: (doc) => {
                    const c = doc.querySelector('[' + MARK + ']');
                    if (!c) return;
                    if (opts.hide) {
                        c.querySelectorAll(opts.hide).forEach((e) => e.style.setProperty('display', 'none', 'important'));
                    }
                    if (typeof opts.prepare === 'function') opts.prepare(c, doc);
                    if (opts.pad) {
                        // 中身の幅を、いまの幅のまま決めてから、外側に余白を足す
                        const cs = doc.defaultView.getComputedStyle(c);
                        const inner = c.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
                        c.style.boxSizing = 'content-box';
                        c.style.width = inner + 'px';
                        c.style.padding = opts.pad + 'px';
                    }
                    if (opts.header && opts.header.length) {
                        const h = doc.createElement('div');
                        h.className = 'shot-header';
                        opts.header.forEach((t, i) => {
                            const line = doc.createElement('div');
                            line.className = i === 0 ? 'shot-header-main' : 'shot-header-sub';
                            line.textContent = t;
                            h.appendChild(line);
                        });
                        c.insertBefore(h, c.firstChild);
                    }
                }
            });
        } finally {
            el.removeAttribute(MARK);
        }
        return new Promise((resolve, reject) => {
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を作れませんでした'))), 'image/png');
        });
    }

    /** facevoice_<kind>_YYYYMMDD_HHMM.png */
    function fileName(kind, date) {
        const d = date instanceof Date ? date : new Date(date || Date.now());
        const p = (n) => String(n).padStart(2, '0');
        return `facevoice_${kind}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.png`;
    }

    /**
     * 画像を保存する。opts.share が true (スマホ・タブレット) で、共有の画面が使えるときは、それを開く
     * (iPhone では「画像を保存」で写真に入る)。使えないときは、ファイルとしてダウンロードする。
     * 'shared' | 'downloaded' | 'cancel' を返す
     */
    async function save(blob, name, opts = {}) {
        if (opts.share && typeof File === 'function' && navigator.canShare && navigator.share) {
            const file = new File([blob], name, { type: 'image/png' });
            let can = false;
            try { can = navigator.canShare({ files: [file] }); } catch (e) { can = false; }
            if (can) {
                try {
                    await navigator.share({ files: [file] });
                    return 'shared';
                } catch (e) {
                    if (e && e.name === 'AbortError') return 'cancel';
                    // 共有できなかったときは、ダウンロードにする
                }
            }
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        return 'downloaded';
    }

    return { load, capture, fileName, save, SRC };
})();
