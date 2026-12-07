/**
 * PhraseWrap.js — 日本語の改行を、ことばのまとまり (文節) の切れ目でだけ起こす (2026-12-06 から)
 *
 * - Chrome・Edge: CSS の word-break: auto-phrase (css/app_style.css) で動くので、ここでは何もしない。
 * - Safari (iPhone のブラウザはすべて)・Firefox: auto-phrase がまだないので、BudouX (Google のオープンソース。
 *   Apache-2.0。https://github.com/google/budoux) で文節の切れ目を求め、そこに <wbr> を入れて、
 *   その親の要素に .pw (= word-break: keep-all) をつける。あとから書きかわった文字も、MutationObserver で同じようにする。
 *   BudouX は、顔の推定 (MediaPipe) と同じ jsDelivr から読む (約34KB)。読めないときは、これまでどおりの改行のまま。
 * - 文字そのものは変えない (<wbr> は見えず、コピーした文字や textContent にも入らない)。
 * - テスト用: ページの URL に ?phrasewrap=js をつけると、Chrome でもこの方法で動く。
 *
 * window.PhraseWrap = { mode: 'css' | 'js', ready, failed, processed }
 */
(function () {
    'use strict';
    // 英語の表示 (js/I18n.js) のときは動かさない (日本語の文字を分けると、英語への置きかえが当たらなくなるため)
    if (window.I18n && window.I18n.lang === 'en') { window.PhraseWrap = { mode: 'off', ready: true, failed: false, processed: 0 }; return; }
    const force = /[?&]phrasewrap=js(?:&|$)/.test(location.search);
    const native = !force && !!(window.CSS && CSS.supports && CSS.supports('word-break', 'auto-phrase'));
    const api = { mode: native ? 'css' : 'js', ready: native, failed: false, processed: 0 };
    window.PhraseWrap = api;
    if (native) return;
    if (force) document.documentElement.classList.add('pw-js');

    const BUDOUX = 'https://cdn.jsdelivr.net/npm/budoux@0.10.5/module/';
    const JA = /[぀-ヿ㐀-鿿豈-﫿ｦ-ﾟ]/;   // ひらがな・カタカナ・漢字
    const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'OPTGROUP', 'TITLE', 'NOSCRIPT', 'CANVAS', 'CODE', 'PRE']);
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const done = new WeakSet();   // <wbr> を入れ終わった文字 (もう一度は調べない)
    let parser = null;
    let observer = null;

    // 入力欄・図 (svg) の中や、.pw-skip をつけた要素の中の文字は、さわらない
    function skipped(el) {
        for (let e = el; e && e !== document.body; e = e.parentElement) {
            if (SKIP.has(e.tagName) || e.namespaceURI === SVG_NS || e.isContentEditable || e.classList.contains('pw-skip')) return true;
        }
        return false;
    }

    function wrapText(node) {
        if (done.has(node) || !node.parentNode) return;
        const text = node.data;
        if (text.length < 2 || !JA.test(text)) return;
        const el = node.parentElement;
        if (!el || skipped(el)) return;
        // 改行しない指定 (white-space: nowrap など) の要素には入れない (<wbr> は nowrap の中でも改行してしまうため。
        // 例: 設定の「一人ひとりに合わせる」のボタンが2行になる)
        const ws = getComputedStyle(el).whiteSpace;
        if (ws === 'nowrap' || ws === 'pre') { done.add(node); return; }
        done.add(node);
        el.classList.add('pw');
        let cuts;
        try { cuts = parser.parseBoundaries(text); } catch (e) { return; }
        cuts = cuts.filter((c) => c > 0 && c < text.length);
        if (!cuts.length) return;   // ひとまとまりの短いことば: .pw だけで、途中では改行しない
        const frag = document.createDocumentFragment();
        let start = 0;
        for (const c of cuts) {
            if (c <= start) continue;
            const t = document.createTextNode(text.slice(start, c));
            done.add(t);
            frag.appendChild(t);
            frag.appendChild(document.createElement('wbr'));
            start = c;
        }
        const last = document.createTextNode(text.slice(start));
        done.add(last);
        frag.appendChild(last);
        node.parentNode.replaceChild(frag, node);
        api.processed++;
    }

    function scan(root) {
        if (root.nodeType === Node.TEXT_NODE) { wrapText(root); return; }
        if (root.nodeType !== Node.ELEMENT_NODE || skipped(root)) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const list = [];
        for (let n = walker.nextNode(); n; n = walker.nextNode()) list.push(n);
        list.forEach(wrapText);
    }

    function onMutations(records) {
        for (const r of records) {
            if (r.type === 'characterData') { done.delete(r.target); wrapText(r.target); }
            else r.addedNodes.forEach(scan);
        }
        observer.takeRecords();   // <wbr> を入れたときの変化は、もう調べなくてよい
    }

    function start() {
        try {
            scan(document.body);
            observer = new MutationObserver(onMutations);
            observer.observe(document.body, { childList: true, characterData: true, subtree: true });
            api.ready = true;
        } catch (e) {
            api.failed = true;
            api.error = String((e && e.message) || e);
        }
    }

    Promise.all([import(BUDOUX + 'parser.js'), import(BUDOUX + 'data/models/ja.js')])
        .then(([P, M]) => {
            parser = new P.Parser(M.model);
            if (document.body) start();
            else document.addEventListener('DOMContentLoaded', start, { once: true });
        })
        .catch((e) => {
            api.failed = true;   // 読めないときは、これまでどおりの改行 (1文字ごとに改行できる) のまま
            api.error = String((e && e.message) || e);
        });
})();
