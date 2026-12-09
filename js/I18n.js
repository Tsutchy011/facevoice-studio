/**
 * I18n.js — 表示の言語 (日本語 / English)。2026-12-07 から (ASA のデモ用に、英語を話す人向けの日本語トレーニング。試験的)
 *
 * - 言語: URL の ?lang=en / ?lang=ja → なければ localStorage の fvs_lang_v1 → なければ日本語。
 * - 日本語のときは、言語の切りかえボタンを動かすだけで、ほかは何もしない (これまでのページのまま)。
 * - English のとき:
 *   - 画面の日本語の文字を、js/I18nEn.js の辞書で英語に置きかえる (文字・aria-label などの属性・キャンバスに描く文字・
 *     確認のダイアログ・ページの題名)。あとから書きかわる文字も MutationObserver で置きかえる。辞書にない文字は日本語のまま。
 *   - 練習で読む・言う日本語 (文章・母音・五十音・ことば) は日本語のまま残し、ローマ字を添える
 *     (漢字をふくむ文は js/RomajiData.js、かなだけの文字はこのファイルの kanaToRomaji)。
 * - アプリの動き・記録・CSV は変えない (CSV の列名はもともと英語。記録の中の日本語はそのまま)。
 *
 * window.I18n = { lang, t(text), setLang(lang), kanaToRomaji(kana), beforeLeave }  (beforeLeave: ページ側が入れる。切りかえの前に呼ぶ)
 */
(function () {
    'use strict';
    const KEY = 'fvs_lang_v1';
    const q = new URLSearchParams(location.search).get('lang');
    let stored = null;
    try { stored = localStorage.getItem(KEY); } catch (e) { /* noop */ }
    const lang = q === 'en' || q === 'ja' ? q : (stored === 'en' ? 'en' : 'ja');
    if (q === 'en' || q === 'ja') { try { localStorage.setItem(KEY, q); } catch (e) { /* noop */ } }

    // ---------- かな → ローマ字 (ヘボン式。長音は ā ī ū ē ō、促音は子音を重ねる) ----------
    const K1 = {
        ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko', サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
        タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to', ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
        マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヰ: 'i', ヱ: 'e', ヲ: 'o',
        ン: 'n', ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo', ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
        バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo', パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po', ヴ: 'vu',
        ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ヮ: 'wa',
    };
    const K2 = {
        キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho', チャ: 'cha', チュ: 'chu', チョ: 'cho', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
        ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo', リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
        ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ヂャ: 'ja', ヂュ: 'ju', ヂョ: 'jo', ビャ: 'bya', ビュ: 'byu', ビョ: 'byo', ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo',
        シェ: 'she', ジェ: 'je', チェ: 'che', ティ: 'ti', ディ: 'di', トゥ: 'tu', ドゥ: 'du', テュ: 'tyu', デュ: 'dyu', ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo',
        フュ: 'fyu', フャ: 'fya', フョ: 'fyo', ウィ: 'wi', ウェ: 'we', ウォ: 'wo', ヴァ: 'va', ヴィ: 'vi', ヴェ: 've', ヴォ: 'vo', ヴュ: 'vyu', ヴャ: 'vya', ヴョ: 'vyo',
        クヮ: 'kwa', グヮ: 'gwa', クァ: 'kwa', グァ: 'gwa', ツァ: 'tsa', ツィ: 'tsi', ツェ: 'tse', ツォ: 'tso', イェ: 'ye',
    };
    const MACRON = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };
    const PUNCT = { '、': ', ', '。': '. ', '？': '? ', '！': '! ', '「': '“', '」': '”', '『': '“', '』': '”', '・': ' ', '　': ' ', '〜': '~', '～': '~', '…': '…', '（': '(', '）': ')' };
    const toKata = (s) => s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
    function kanaToRomaji(kana) {
        const s = toKata(String(kana || ''));
        let out = '';
        let gem = false;   // 次の音の子音を重ねる (っ)
        for (let i = 0; i < s.length; i++) {
            const c = s[i], two = s.slice(i, i + 2);
            let syl = null;
            if (K2[two]) { syl = K2[two]; i++; } else if (K1[c] != null) syl = K1[c];
            if (c === 'ッ') { gem = true; continue; }
            if (c === 'ー') {
                const last = out.slice(-1);
                out = MACRON[last] ? out.slice(0, -1) + MACRON[last] : out + (last === 'n' ? 'n' : '-');   // 「んー」は nn
                continue;
            }
            if (syl != null) {
                if (c === 'ン') {
                    const nx = s.slice(i + 1, i + 3), nr = K2[nx] || K1[nx[0]] || '';
                    out += /^[aiueoy]/.test(nr) ? "n'" : 'n';
                    continue;
                }
                if (gem) { out += syl.startsWith('ch') ? 't' + syl : (/^[aiueo]/.test(syl) ? "'" + syl : syl[0] + syl); gem = false; }
                else out += syl;
                continue;
            }
            if (gem) { out += "'"; gem = false; }
            out += PUNCT[c] != null ? PUNCT[c] : c;
        }
        if (gem) out += "'";
        return out.replace(/\s+([,.?!])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    }

    const api = { lang, t: (s) => s, setLang, kanaToRomaji, beforeLeave: null };
    window.I18n = api;

    // 言語を切りかえる: ページを読み込み直す。履歴は増やさない (「戻る」で、前の言語のページにもどらない)。
    // 2026-12-09 から: 読み込み直す前に、ページ側 (api.beforeLeave) で、カメラとマイクを手放してもらう。iPhone の Safari では、
    // 前のページがつかんだまま読み込み直すと、新しいページでカメラやマイクが見つからないことがあった
    let switching = false;
    function setLang(l) {
        if (switching) return;
        switching = true;
        try { localStorage.setItem(KEY, l); } catch (e) { /* noop */ }
        const u = new URL(location.href);
        u.searchParams.set('lang', l);
        const go = () => location.replace(u.toString());
        let wait = null;
        try { wait = typeof api.beforeLeave === 'function' ? api.beforeLeave() : null; } catch (e) { wait = null; }
        if (wait && typeof wait.then === 'function') Promise.race([wait, new Promise((r) => setTimeout(r, 1500))]).then(go, go);
        else go();
    }

    // 言語の切りかえボタン (設定の「言語 / Language」と、はじめての案内の右上)。どちらの言語でも動かす
    function wireLangControls() {
        document.querySelectorAll('#seg-lang button').forEach((b) => {
            b.setAttribute('aria-checked', String(b.dataset.value === lang));
            b.addEventListener('click', () => { if (b.dataset.value !== lang) setLang(b.dataset.value); });
        });
        const tg = document.getElementById('btn-lang-toggle');
        if (tg) {
            tg.textContent = lang === 'en' ? '日本語' : 'English';
            tg.setAttribute('lang', lang === 'en' ? 'ja' : 'en');
            tg.addEventListener('click', () => setLang(lang === 'en' ? 'ja' : 'en'));
        }
    }
    if (lang !== 'en') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireLangControls, { once: true });
        else wireLangControls();
        return;
    }

    // ================= ここから English のときだけ =================
    const D = window.I18N_EN || { exact: {}, patterns: [], html: [] };
    const ROMAJI = window.ROMAJI || {};
    const JA = /[぀-ヿ㐀-鿿]/;
    const KANA_ONLY = /^[぀-ヿー・、。？！\s]+$/;
    const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // 「{1}文目（全{2}文）…」のような型を、正規表現にする。決まった文字が少ない型は使わない (何にでも当たるため):
    // 日本語の字が2つ以上、または日本語の字1つと全角のかっこ・句読点で合わせて3つ以上 (例: {1}（{2} / {3}行）)
    const FWP = /[（）「」『』、。：／]/g;
    // {n} に入れてよい文字。すぐ後ろが とじかっこ (」』、または （{n}） の ）) のときは、そのかっこを入れない
    // (例: 「{1}」が高め が、「ド」が高め、「レ」が高め の全体に当たらないように)。
    // ただし、中でとじている「…」は入れてよい (例: 次は「…開けて「あー」」を録音します の {1})
    function capClass(parts, i, extra) {
        const c = (parts[i + 1] || '')[0], prev = parts[i - 1] || '';
        if (c === '」') return '(?:[^「」' + extra + ']|「[^「」' + extra + ']*」)';
        if (c === '』') return '(?:[^『』' + extra + ']|『[^『』' + extra + ']*』)';
        if (c === '）' && prev.endsWith('（')) return '[^' + c + extra + ']';
        return extra ? '[^' + extra + ']' : '[\\s\\S]';
    }
    function compile(ja, en) {
        const parts = norm(ja).split(/(\{\d+\})/);
        let re = '^', lit = '';
        const order = [];
        parts.forEach((p, i) => {
            const m = /^\{(\d+)\}$/.exec(p);
            if (!m) { re += esc(p); lit += p; return; }
            // すぐ後ろも {n} のときは、数字をひとまとまりで取る (120 を 1 と 20 に分けない)
            const nextIsPh = parts[i + 1] === '' && /^\{\d+\}$/.test(parts[i + 2] || '');
            const cl = capClass(parts, i, '');
            re += nextIsPh ? `(\\d[\\d.,]*|${cl}+?)` : `(${cl}+?)`;
            order.push(+m[1]);
        });
        const nJa = (lit.match(/[぀-ヿ㐀-鿿]/g) || []).length, nFw = (lit.match(FWP) || []).length;
        if (nJa < 2 && !(nJa === 1 && nFw >= 2)) return null;
        const lits = parts.filter((p) => p && !/^\{\d+\}$/.test(p));
        const first = parts[0] || '', last = parts[parts.length - 1] || '';
        return { re: new RegExp(re + '$'), order, en, lit: lit.length, lits,
            head: first && !/^\{\d+\}$/.test(first) ? first : '', tail: last && !/^\{\d+\}$/.test(last) ? last : '' };
    }
    // 型の決まった文字が、この順に入っているか。入っていなければ正規表現を試さない (長い文で時間がかかりすぎないように)
    function litsInOrder(key, p) {
        if (p.head && !key.startsWith(p.head)) return false;
        if (p.tail && !key.endsWith(p.tail)) return false;
        let pos = 0;
        for (const l of p.lits) {
            const i = key.indexOf(l, pos);
            if (i < 0) return false;
            pos = i + l.length;
        }
        return true;
    }
    const PATTERNS = (D.patterns || []).map(([ja, en]) => compile(ja, en)).filter(Boolean).sort((a, b) => b.lit - a.lit);
    // タグ (<b>・<small>) をふくむ型。要素の中身 (innerHTML) のはじめが、タグまで型と同じときだけ使う。
    // {n} にはタグを入れない (中の部品をこわさないため)。型のあとに続く部品 (<span class="passage-id"> など) は、そのまま残す
    function compileHtml(ja, en) {
        const parts = norm(ja).split(/(\{\d+\})/);
        let re = '^';
        const order = [];
        parts.forEach((p, i) => {
            const m = /^\{(\d+)\}$/.exec(p);
            if (!m) { re += esc(p); return; }
            const nextIsPh = parts[i + 1] === '' && /^\{\d+\}$/.test(parts[i + 2] || '');
            const cl = capClass(parts, i, '<>');
            re += nextIsPh ? `(\\d[\\d.,]*|${cl}+?)` : `(${cl}*?)`;
            order.push(+m[1]);
        });
        if (!JA.test(ja.replace(/<[^>]*>/g, ''))) return null;
        const first = parts[0] || '';
        return { re: new RegExp(re + '(?=<|$)'), order, en, lits: parts.filter((p) => p && !/^\{\d+\}$/.test(p)),
            head: first && !/^\{\d+\}$/.test(first) ? first : '', tail: '' };
    }
    const HTMLP = (D.html || []).map(([ja, en]) => compileHtml(ja, en)).filter(Boolean);

    // 型の {n} に入ったとき、そのまま置きかえることば (母音・音階・数え方など)。型の外 (1つだけの文字) では使わない
    const SOLFEGE = { ド: 'Do', レ: 'Re', ミ: 'Mi', ファ: 'Fa', ソ: 'Sol', ラ: 'La', シ: 'Ti' };
    const CAP = Object.assign({ あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', ん: 'n' }, SOLFEGE, D.capture || {});
    const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
    const dash = (v) => v.replace(/(\d)\s*[〜～]\s*(?=\d)/g, '$1–');   // 数の範囲 5.0〜6.7 → 5.0–6.7
    const cache = new Map();
    function fill(p, m) {
        const vals = {};
        p.order.forEach((n, i) => { vals[n] = m[i + 1]; });
        return { vals, apply: (tmpl, wrap) => tmpl.replace(/\{(\d+)\}/g, (_, n) => {
            const v = vals[n];
            if (v == null) return '';
            const t2 = hasOwn(CAP, v) ? CAP[v] : tr(v);
            const out = t2 == null ? dash(v) : t2;
            return wrap ? wrap(out) : out;
        }) };
    }
    function lookup(key) {   // 辞書 (そのままの文字 → 型) だけで訳す
        if (hasOwn(D.exact, key)) return D.exact[key];
        if (key.length > 400) return null;
        for (const p of PATTERNS) {
            if (!litsInOrder(key, p)) continue;
            const m = p.re.exec(key);
            if (m) return fill(p, m).apply(p.en);
        }
        return null;
    }
    function tr(text) {
        const key = norm(text);
        if (!key || !JA.test(key)) return null;
        if (cache.has(key)) return cache.get(key);
        cache.set(key, null);   // 訳している途中で同じ文字に来ても、くり返さない
        let out = lookup(key);
        if (out == null) out = fallback(key);
        if (cache.size > 8000) cache.clear();
        cache.set(key, out);
        return out;
    }
    // 辞書にないときの言いかえ: 数と単位・前の記号・かぎかっこ・後ろの (A)・区切りで並べた語・いくつかの文
    const UNITS = [
        [/^([+\-−±]?[\d.,]+)\s*秒$/, '$1 s'], [/^約\s*([\d.,]+)\s*秒$/, 'about $1 s'], [/^([+\-−±]?[\d.,]+)\s*分$/, '$1 min'], [/^約\s*([\d.,]+)\s*分$/, 'about $1 min'],
        [/^約\s*([\d.,]+)$/, 'about $1'], [/^(\d+)\s*回$/, '$1×'], [/^([+\-−±]?[\d.,]+)\s*モーラ\/秒$/, '$1 morae/s'], [/^([+\-−±]?[\d.,]+)\s*音\/秒$/, '$1 morae/s'],
        [/^([+\-−±]?[\d.,]+)\s*モーラ$/, '$1 morae'], [/^([+\-−±]?[\d.,]+)\s*音$/, '$1 morae'], [/^(\d+)\s*文$/, '$1 sentences'], [/^([+\-−±]?[\d.,]+)\s*点$/, '$1 pts'],
        [/^([+\-−±]?[\d.,]+)\s*半音$/, '$1 st'], [/^(\d+)\s*行$/, '$1 rows'], [/^(\d+)\s*日$/, '$1 days'],
    ];
    // 「…」でかこんだ練習の文 (例: ITA E001 「えっ嘘でしょ」、評価① 「青い空」) は、日本語のまま。前の語 (評価① など) は訳す
    const QUOTED = /^(.*?)\s*「([^「」]+)」$/;
    const SEPS = [[' ／ ', ' / '], [' / ', ' / '], [' ・ ', ' · '], ['・', ' · '], ['、', ', ']];
    function fallback(key) {
        for (const [re, rep] of UNITS) if (re.test(key)) return key.replace(re, rep);
        let m = /^([-━─—•◎○△↑↓→\s]+)(.*[぀-ヿ㐀-鿿].*)$/.exec(key);   // 前の記号 (グラフの凡例の -- や ━) は、そのまま
        if (m) { const r = tr(m[2]); return r == null ? null : m[1] + r; }
        m = /^「(.+)」$/.exec(key);                                     // 「…」 → “…”
        if (m) { const r = tr(m[1]); return r == null ? null : '“' + r + '”'; }
        m = /^(.+?)\s*[（(]([^（）()぀-ヿ㐀-鿿]*)[）)]$/.exec(key);       // 後ろの (ITA Emotion)・(A) などは、そのまま
        if (m) { const r = tr(m[1]); return r == null ? null : r + ' (' + m[2] + ')'; }
        for (const [sep, join] of SEPS) {                                 // 区切りで並べた語は、1つずつ訳す (全部訳せるときだけ)
            if (!key.includes(sep)) continue;
            const outp = key.split(sep).map((p) => {
                if (!JA.test(p)) return p;
                const r = tr(p);
                if (r != null) return r;
                if (KANA_ONLY.test(p) && p.length <= 4) return kanaToRomaji(p);   // 拗音の行「しゃ・ちゃ・にゃ」の「しゃ」など
                const q = sep !== '、' && QUOTED.exec(p.trim());
                if (!q) return null;
                const pre = q[1] ? q[1].split(' ').map((w) => (JA.test(w) ? tr(w) : w)) : [];
                if (pre.some((w) => w == null)) return null;
                const rj = ROMAJI[q[2]] || ROMAJI[q[2] + '。'] || ROMAJI[q[2] + '？'] || (KANA_ONLY.test(q[2]) ? kanaToRomaji(q[2]) : '');
                return (pre.length ? pre.join(' ') + ' ' : '') + '“' + q[2] + '”' + (rj ? ' (' + rj.replace(/[.。]$/, '') + ')' : '');
            });
            if (outp.every((x) => x != null)) return outp.map((x) => x.trim()).join(join);
        }
        const sents = key.match(/[^。]+。?|。/g);                           // いくつかの文をつなげた文字は、文ごとに訳す
        if (sents && sents.length > 1) {
            const out = [];
            for (let i = 0; i < sents.length;) {
                let j = sents.length;
                for (; j > i; j--) {
                    if (i === 0 && j === sents.length) continue;
                    const c = sents.slice(i, j).join('');
                    const r = JA.test(c) ? tr(c) : c;
                    if (r != null) { out.push(r.trim()); break; }
                }
                if (j === i) return null;
                i = j;
            }
            return out.join(' ');
        }
        return null;
    }
    api.t = (s) => { if (s == null) return s; const r = tr(String(s)); return r == null ? s : r; };

    // ---------- 練習で読む日本語 (ローマ字を添える) ----------
    const CONTENT = '#reading-hud-text, #passage-box, #artic-phrase-box, #intonation-hud-phrase, #artic-free-list, #practice-prompt, #intonation-emotion-box, #intonation-pattern-phrase';
    const lines = new WeakMap();   // 文章の要素 → ローマ字の行
    function romajiOf(line) {
        const k = norm(line);
        if (!k) return '';
        if (ROMAJI[k]) return ROMAJI[k];
        if (KANA_ONLY.test(k)) return kanaToRomaji(k);
        return null;
    }
    function doContent(el) {
        if (el.id === 'practice-prompt') {   // 1文字のかな (母音・五十音など) は、下にローマ字。数字や指示の文は訳す
            const t = norm(el.textContent);
            if (t && KANA_ONLY.test(t)) { el.dataset.romaji = kanaToRomaji(t); el.setAttribute('lang', 'ja'); return; }
            delete el.dataset.romaji;
            el.removeAttribute('lang');
            textNodes(el).forEach(doText);
            return;
        }
        if (el.id === 'artic-free-list') {   // 自由ペースの五十音: 行ごとに、ローマ字を添える
            el.setAttribute('lang', 'ja');
            el.querySelectorAll(':scope > div').forEach((d) => {
                const first = d.firstChild;
                const r = first && first.nodeType === 3 ? romajiOf(first.data) : null;
                if (r) d.dataset.romaji = r;
            });
            textNodes(el).forEach((n) => { if (!(n.parentElement && n.parentElement.tagName === 'DIV' && n === n.parentElement.firstChild)) doText(n); });
            return;
        }
        const text = el.textContent || '';
        const rom = text.split('\n').map(romajiOf);
        let line = lines.get(el);
        if (!text.trim() || rom.every((r) => r == null)) {   // 練習の文でない (指示など) → 英語に
            if (line) line.hidden = true;
            el.removeAttribute('lang');
            textNodes(el).forEach(doText);
            return;
        }
        el.setAttribute('lang', 'ja');
        if (!line) {
            line = document.createElement('div');
            line.className = 'romaji-line';
            line.setAttribute('lang', 'en');
            line.dataset.for = el.id;
            el.insertAdjacentElement('afterend', line);
            lines.set(el, line);
        }
        line.textContent = rom.map((r) => r || '').join('\n');
        line.hidden = el.hidden;
    }

    // ---------- 文字・属性・型 (タグをふくむ文) ----------
    const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'svg']);
    function skipped(el) {
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
            if (SKIP_TAGS.has(e.tagName) || e.hasAttribute('data-i18n-skip') || e.classList.contains('artic-char') || e.classList.contains('vowel-char')) return true;
        }
        return false;
    }
    function textNodes(root) {
        const out = [];
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
        return out;
    }
    const FW = { '（': ' (', '）': ')', '、': ', ', '。': '. ', '：': ': ', '・': ' · ', '「': '“', '」': '”' };
    // 文の選択肢 (練習する日本語の文) には、ローマ字を添える (例: 「E001 えっ嘘でしょ — E' uso desho」)。
    // 「…」で切れている選択肢は、同じ文ではじまるローマ字を探して、同じくらいの長さで切る
    const OPT_SEL = new Set(['passage-select', 'intonation-emotion-select', 'artic-phrase-select']);
    const optDone = new WeakMap();   // 選択肢の文字 → ローマ字を添えたあとの文字 (2回添えないように)
    function optWithRomaji(node, text) {
        const sel = node.parentElement && node.parentElement.closest('select');
        if (!sel || !OPT_SEL.has(sel.id)) return text;
        const i = text.search(JA);
        if (i < 0) return text;
        let ja = text.slice(i).trim();
        const cut = /…$/.test(ja);
        ja = ja.replace(/…$/, '');
        if (/[A-Za-z]/.test(ja)) return text;
        const full = Object.keys(ROMAJI).find((k) => k === ja || (k.startsWith(ja) && (cut || /^[。、？！!?.\s]*$/.test(k.slice(ja.length)))));
        let r = full ? ROMAJI[full] : (KANA_ONLY.test(ja) ? kanaToRomaji(ja) : null);
        if (!r) return text;
        r = r.replace(/\s+/g, ' ').trim();
        if (cut && full && full.length > ja.length) {
            const n = Math.max(8, Math.round(r.length * ja.length / full.length));
            const sp = r.lastIndexOf(' ', n);
            r = r.slice(0, sp > 6 ? sp : n).replace(/[,.]$/, '') + '…';
        }
        return text + ' — ' + r;
    }
    function doText(node) {
        const p = node.parentElement;
        if (p && /^[\s（）、。：・「」]+$/.test(node.data) && !skipped(p)) {   // 全角のかっこ・読点だけ (訳の前後に残ったもの)
            const v = node.data.replace(/[（）、。：・「」]/g, (c) => FW[c]);
            if (v !== node.data) node.data = v;
            return;
        }
        if (!p || !JA.test(node.data) || skipped(p)) return;
        const isOpt = p.tagName === 'OPTION';
        if (isOpt && optDone.get(node) === node.data) return;
        const r = tr(node.data);
        if (r == null && !isOpt) return;
        const s = node.data;
        let v = r == null ? s : s.match(/^\s*/)[0] + r + s.match(/\s*$/)[0];
        if (isOpt) { v = optWithRomaji(node, v); optDone.set(node, v); }
        if (v !== s) node.data = v;
    }
    const ATTRS = ['aria-label', 'title', 'placeholder', 'alt', 'label'];   // label: 選択肢のまとまり (optgroup) の名前
    function doAttr(el, name) {
        const v = el.getAttribute(name);
        if (!v || !JA.test(v) || (el.closest && el.closest('[data-i18n-skip], svg'))) return;
        const r = tr(v);
        if (r != null && r !== v) el.setAttribute(name, r);
    }
    const INLINE = new Set(['B', 'STRONG', 'EM', 'I', 'SMALL', 'SPAN', 'BR', 'SUB', 'SUP', 'MARK', 'CODE']);
    function onlyInline(el) {
        for (const c of el.querySelectorAll('*')) if (!INLINE.has(c.tagName) || c.id) return false;
        return true;
    }
    const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' }[e]));
    function fillHtml(p, m) {
        const vals = {};
        p.order.forEach((n, i) => { vals[n] = m[i + 1]; });
        return p.en.replace(/\{(\d+)\}/g, (_, n) => {
            const v = vals[n];
            if (v == null) return '';
            const raw = unesc(v);
            const t2 = hasOwn(CAP, raw) ? CAP[raw] : tr(raw);
            return t2 == null ? dash(v) : escHtml(t2);
        });
    }
    function doHtml(el) {   // タグをふくむ文 (例: 長さ: <b>51</b>音) は、要素の中身ごと英語にする
        // 中が文字の飾り (b・span など) だけの要素にかぎる。部品 (select・p・id のある要素) をふくむ要素は、こわさないように置きかえない
        if (!HTMLP.length || !el.firstElementChild || skipped(el) || !onlyInline(el)) return false;
        const h = norm(el.innerHTML);
        if (!JA.test(h) || h.length > 600) return false;
        for (const p of HTMLP) {
            if (!litsInOrder(h, p)) continue;
            const m = p.re.exec(h);
            if (!m) continue;
            el.innerHTML = fillHtml(p, m) + h.slice(m[0].length);
            // 型のあとに残した部品 (例: <span class="passage-id">台本 第4回</span>) の文字も訳す
            el.querySelectorAll('*').forEach((c) => { for (const a of ATTRS) if (c.hasAttribute(a)) doAttr(c, a); });
            textNodes(el).forEach(doText);
            return true;
        }
        return false;
    }
    function processEl(root) {
        const ce = root.closest ? root.closest(CONTENT) : null;
        if (ce) { doContent(ce); return; }
        const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        const els = [root];
        for (let n = w.nextNode(); n; n = w.nextNode()) els.push(n);
        const contents = [];
        for (const el of els) {
            if (el.matches && el.matches(CONTENT)) { contents.push(el); continue; }
            for (const a of ATTRS) if (el.hasAttribute && el.hasAttribute(a)) doAttr(el, a);
            // 五十音の1音・母音のカードの文字 (あ など) は、日本語のまま、ローマ字を添える
            if (el.classList && (el.classList.contains('artic-char') || el.classList.contains('vowel-char'))) { el.dataset.romaji = kanaToRomaji(el.textContent); el.setAttribute('lang', 'ja'); }
        }
        for (const el of els) if (!contents.some((c) => c.contains(el))) doHtml(el);
        textNodes(root).forEach((n) => { if (!contents.some((c) => c.contains(n))) doText(n); });
        contents.forEach(doContent);
    }
    function onRecords(records) {
        for (const r of records) {
            const t = r.target;
            if (r.type === 'characterData') {
                const ce = t.parentElement && t.parentElement.closest(CONTENT);
                if (ce) doContent(ce);
                else if (t.parentElement && (t.parentElement.classList.contains('artic-char') || t.parentElement.classList.contains('vowel-char'))) processEl(t.parentElement);
                else doText(t);
            } else if (r.type === 'childList') {
                const ce = t.closest ? t.closest(CONTENT) : null;
                if (ce) { doContent(ce); continue; }
                if (t.nodeType === 1 && doHtml(t)) continue;
                r.addedNodes.forEach((n) => { if (n.nodeType === 3) doText(n); else if (n.nodeType === 1) processEl(n); });
            } else if (r.type === 'attributes') {
                if (r.attributeName === 'hidden') { const line = lines.get(t); if (line) line.hidden = t.hidden; } else doAttr(t, r.attributeName);
            }
        }
    }

    // ---------- キャンバスの文字・確認のダイアログ ----------
    // かなだけの文字 (「ほんとう」「よい」などのグラフの下のことば、母音の名前) は、練習のことばなので訳さない
    // ただし、音階 (ド・レ・ミ…) は英語の Do・Re・Mi にする
    const canvasT = (text) => {
        if (typeof text !== 'string') return text;
        const t = text.trim();
        if (KANA_ONLY.test(t)) return hasOwn(SOLFEGE, t) ? SOLFEGE[t] : text;
        return api.t(text);
    };
    const C2 = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
    if (C2) {
        for (const fn of ['fillText', 'strokeText']) {
            const orig = C2[fn];
            C2[fn] = function (text, ...rest) { return orig.call(this, canvasT(text), ...rest); };
        }
        const mt = C2.measureText;
        C2.measureText = function (text) { return mt.call(this, canvasT(text)); };
    }
    const oc = window.confirm.bind(window);
    window.confirm = (m) => oc(api.t(String(m)));

    function start() {
        document.documentElement.lang = 'en';
        document.documentElement.classList.add('lang-en');
        const tt = document.querySelector('title');
        if (tt) doText(tt.firstChild || tt);
        processEl(document.body);
        const mo = new MutationObserver((recs) => { onRecords(recs); mo.takeRecords(); });
        mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(['hidden']) });
        api.ready = true;
        wireLangControls();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();
