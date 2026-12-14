/**
 * GuidedTour.js — FaceVoice Studio のチュートリアル (2026-12-14 から)。
 * FaceVoice Studio だけで使う (ほかのデモが使う TutorialManager.js は、そのまま)。
 *
 * 画面の一部を明るい枠で囲み (まわりは暗くする)、ふきだしで説明する。段 (step) の進み方は3つ:
 *  - 'next'  : 説明を読んで「次へ」で進む。画面は押せない (説明だけ)
 *  - 'click' : 枠の中のボタンを押してもらって進む。枠の中だけ押せる (枠のまわりが波のように光って、押すところを知らせる)
 *  - 'wait'  : ふきだしを出さずに、ページからの知らせ (signal) を待つ (練習している間など)
 * どの段でも、ふきだしの × (と Esc キー) で、チュートリアルをやめられる。
 * 文字は日本語で渡す (英語の表示のときは、js/I18n.js が辞書で英語に置きかえる)。
 *
 * const tour = new GuidedTour({ total, onEnd(reason) })    reason: 'done' (最後まで見た) / 'close' (途中でやめた)
 * tour.start(steps, id?, opts?)  段の一覧を渡して始める (id がなければ、はじめの段から)
 *   step = {
 *     id, num,                 // num: ふきだしの「num / total」(なければ出さない)
 *     target,                  // 囲むもの: セレクタ・要素・要素を返す関数。null (や、見えていないとき) は、画面の中央に出す
 *     title, text,             // 文字。text は \n で段落を分ける。関数なら (opts) => 文字 (goto の opts を受けとる)
 *     mode,                    // 'next' (ふつう) | 'click' | 'wait'
 *     click,                   // mode 'click': 押すと進むボタンのセレクタ (なければ target)
 *     after,                   // 次の段の id (なければ、一覧の次の段)
 *     nextLabel,               // 「次へ」のかわりの文字 (最後の段の「おわる」など)
 *     extra: { label, run(tour) },   // 小さなボタン (「練習はとばす」など)
 *     on: { name(data, tour) },      // ページからの知らせ (tour.signal(name, data)) を受けとる
 *     enter(tour, opts),       // 段に入ったとき (練習の画面にもどすなど)
 *     leave(tour),             // 段を出るとき (見張りのタイマーを止めるなど)
 *     skipIf()                 // true を返すときは、この段をとばす
 *   }
 * tour.goto(id, opts?) / tour.next() / tour.end(reason) / tour.signal(name, data)
 * tour.active (動いているか) / tour.stepId (いまの段)
 * GuidedTour.hint(target, text, { ms }) — 小さなふきだしで、場所を知らせる (暗くしない。× ・ほかのところを押す・Esc・時間がたつと消える)
 */
(function () {
    'use strict';
    const PAD = 6;     // 枠と、囲むものとの間 (px)
    const GAP = 14;    // ふきだしと枠の間
    const EDGE = 10;   // 画面のはしとの間

    function el(tag, cls, attrs) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (attrs) for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]);
        return e;
    }
    // 囲むものを探す。見えていないもの (hidden・幅も高さもない) は、ないものとする
    function find(t) {
        if (!t) return null;
        if (typeof t === 'function') t = t();
        if (typeof t === 'string') t = document.querySelector(t);
        if (!t || !t.isConnected || !t.getClientRects().length) return null;
        const r = t.getBoundingClientRect();
        return r.width || r.height ? t : null;
    }
    // 画面に固定された場所 (下のボタンの列・上の見出し) にあるか。あるときは、ページを動かさない
    function pinned(node) {
        for (let n = node; n && n !== document.body; n = n.parentElement) {
            const p = getComputedStyle(n).position;
            if (p === 'fixed' || p === 'sticky') return true;
        }
        return false;
    }
    // 囲むものが画面に入っていなければ、まん中あたりに来るまで、ページを動かす
    function reveal(t) {
        if (!t || pinned(t)) return;
        const r = t.getBoundingClientRect();
        const top = (() => {
            const h = document.querySelector('.app-top');
            return h ? Math.max(0, h.getBoundingClientRect().bottom) : 0;
        })();
        const dock = document.querySelector('.control-dock');
        const bottom = dock && dock.getBoundingClientRect().height ? dock.getBoundingClientRect().top : window.innerHeight;
        if (r.top >= top + 8 && r.bottom <= bottom - 8) return; // もう見えている
        const room = bottom - top;
        // 背の高いものは、上を見出しの下にそろえる。低いものは、見えるところのまん中に
        const dy = r.height > room * 0.6 ? r.top - top - 12 : (r.top + r.height / 2) - (top + room / 2);
        window.scrollBy(0, dy);
    }
    const textOf = (v, opts) => (typeof v === 'function' ? v(opts || {}) : (v || ''));

    class GuidedTour {
        constructor({ total = 0, onEnd = null } = {}) {
            this.total = total;
            this.onEnd = onEnd;
            this.steps = [];
            this.active = false;
            this.stepId = null;
            this.cur = null;
            this.opts = {};
            this.ui = null;
            this._target = null;
            this._raf = 0;
            this._last = '';
            this._described = null;    // ふきだしの文で説明しているボタン (aria-describedby を付けたもの)
            this._onKey = (e) => this._key(e);
            this._onClick = (e) => this._click(e);
        }

        _build() {
            const L = el('div', 'gt-layer');
            L.hidden = true;
            const dim = el('div', 'gt-dim');                 // 囲むものがないとき (画面の中央に出すとき) の暗い幕
            const spot = el('div', 'gt-spot', { 'aria-hidden': 'true' }); // 囲む枠。まわりは、枠の大きな影で暗くする
            // 押せないところ (上・下・左・右)。'click' の段では、枠の中だけ押せるよう、枠のまわりに4つ置く
            const blocks = ['t', 'b', 'l', 'r'].map((s) => { const b = el('div', 'gt-block'); b.dataset.side = s; return b; });
            const pop = el('div', 'gt-pop', { role: 'dialog', 'aria-labelledby': 'gt-title', 'aria-describedby': 'gt-text', tabindex: '-1' });
            const head = el('div', 'gt-head');
            const count = el('span', 'gt-count');
            const close = el('button', 'gt-close', { type: 'button', 'aria-label': 'チュートリアルをやめる', title: 'チュートリアルをやめる' });
            close.textContent = '×';
            head.append(count, close);
            const title = el('div', 'gt-title', { id: 'gt-title' });
            const text = el('div', 'gt-text', { id: 'gt-text' });
            const acts = el('div', 'gt-actions');
            const extra = el('button', 'btn btn-ghost gt-extra', { type: 'button' });
            const next = el('button', 'btn btn-primary gt-next', { type: 'button' });
            acts.append(extra, next);
            const arrow = el('div', 'gt-arrow', { 'aria-hidden': 'true' });
            pop.append(head, title, text, acts, arrow);
            L.append(dim, spot, ...blocks, pop);
            document.body.appendChild(L);
            close.addEventListener('click', () => this.end('close'));
            next.addEventListener('click', () => this.next());
            extra.addEventListener('click', () => { const s = this.cur; if (s && s.extra && s.extra.run) s.extra.run(this); });
            this.ui = { L, dim, spot, blocks, pop, count, close, title, text, extra, next, arrow };
        }

        start(steps, id, opts) {
            if (!this.ui) this._build();
            this.steps = steps || [];
            if (!this.steps.length) return;
            this.active = true;
            document.addEventListener('keydown', this._onKey, true);
            document.addEventListener('click', this._onClick, true);
            this.goto(id || this.steps[0].id, opts);
        }

        _find(id) { return this.steps.find((s) => s.id === id) || null; }
        _after(s) { return s.after ? this._find(s.after) : (this.steps[this.steps.indexOf(s) + 1] || null); }

        goto(id, opts = {}) {
            if (!this.active) return;
            let s = this._find(id);
            for (let guard = 0; s && s.skipIf && s.skipIf() && guard < 20; guard++) s = this._after(s);
            this._leave();
            if (!s) { this.end('done'); return; }
            this.cur = s;
            this.stepId = s.id;
            this.opts = opts || {};
            if (s.enter) s.enter(this, this.opts);
            if (this.cur !== s || !this.active) return; // enter の中で、ほかの段に移った・終わった
            this._render();
        }

        next() {
            const s = this.cur;
            if (!this.active || !s) return;
            const n = this._after(s);
            if (!n) { this.end('done'); return; }
            this.goto(n.id);
        }

        signal(name, data) {
            const s = this.cur;
            if (!this.active || !s || !s.on || typeof s.on[name] !== 'function') return;
            s.on[name](data, this);
        }

        end(reason = 'close') {
            if (!this.active) return;
            this._leave();
            this.active = false;
            this.cur = null;
            this.stepId = null;
            document.removeEventListener('keydown', this._onKey, true);
            document.removeEventListener('click', this._onClick, true);
            if (this.ui) this.ui.L.hidden = true;
            if (this.onEnd) this.onEnd(reason);
        }

        // 段を出るときの片づけ
        _leave() {
            cancelAnimationFrame(this._raf);
            this._raf = 0;
            if (this._described) {
                const [b, prev] = this._described;
                if (prev == null) b.removeAttribute('aria-describedby'); else b.setAttribute('aria-describedby', prev);
                this._described = null;
            }
            const s = this.cur;
            if (s && s.leave) s.leave(this);
        }

        _render() {
            const s = this.cur, u = this.ui;
            if (s.mode === 'wait') { u.L.hidden = true; return; }
            const click = s.mode === 'click';
            u.L.dataset.mode = click ? 'click' : 'next';
            u.count.textContent = s.num && this.total ? `${s.num} / ${this.total}` : '';
            u.count.hidden = !u.count.textContent;
            u.title.textContent = textOf(s.title, this.opts);
            u.title.hidden = !u.title.textContent;
            const txt = textOf(s.text, this.opts);
            u.text.replaceChildren(...txt.split('\n').filter(Boolean).map((line) => { const p = el('p'); p.textContent = line; return p; }));
            u.next.hidden = click;
            u.next.textContent = s.nextLabel || '次へ';
            u.extra.hidden = !s.extra;
            if (s.extra) u.extra.textContent = s.extra.label;
            u.L.hidden = false;
            const t = find(s.target);
            this._target = t;
            if (t) reveal(t);
            this._last = '';
            this._place();
            const loop = () => { this._place(); this._raf = requestAnimationFrame(loop); };
            this._raf = requestAnimationFrame(loop);
            // キーボードの位置: 説明の段は「次へ」に。押してもらう段は、押すボタンに (読み上げでは、ふきだしの文が説明として読まれる)
            let focus = click ? this._clickTarget() : u.next;
            if (click && focus) {
                this._described = [focus, focus.getAttribute('aria-describedby')];
                focus.setAttribute('aria-describedby', 'gt-title gt-text');
            }
            if (!focus || focus.hidden) focus = u.pop;
            try { focus.focus({ preventScroll: true }); } catch (e) { /* noop */ }
        }

        _clickTarget() {
            const s = this.cur;
            if (!s) return null;
            if (typeof s.click === 'string') {
                const els = Array.from(document.querySelectorAll(s.click)).filter((e) => find(e));
                // 囲んでいるものの中にあるボタンを先に
                return els.find((e) => this._target && this._target.contains(e)) || els[0] || this._target;
            }
            return this._target;
        }

        // 枠・押せないところ・ふきだしの位置を、いまの画面に合わせる (画面が動いたら、そのつど)
        _place() {
            const u = this.ui, s = this.cur;
            if (!s || !this.active || u.L.hidden) return;
            let t = this._target;
            if (t && !find(t)) t = this._target = find(s.target);
            const vw = document.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
            let box = null;
            if (t) {
                const r = t.getBoundingClientRect();
                // 画面の中に見えている部分だけを囲む
                const l = Math.max(2, r.left - PAD), tp = Math.max(2, r.top - PAD), rt = Math.min(vw - 2, r.right + PAD), bt = Math.min(vh - 2, r.bottom + PAD);
                if (rt - l > 4 && bt - tp > 4) box = { l, t: tp, r: rt, b: bt };
            }
            const key = (box ? [box.l, box.t, box.r, box.b] : ['c']).concat([vw, vh, u.pop.offsetHeight]).map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(',');
            if (key === this._last) return;
            this._last = key;
            u.dim.hidden = !!box;
            u.spot.hidden = !box;
            if (box) Object.assign(u.spot.style, { left: box.l + 'px', top: box.t + 'px', width: (box.r - box.l) + 'px', height: (box.b - box.t) + 'px' });
            // 押せないところ: 'click' の段では枠のまわりだけ。ほかの段は、画面ぜんぶ
            const [bT, bB, bL, bR] = u.blocks;
            const set = (b, l, tp, w, h) => { b.hidden = !(w > 0 && h > 0); Object.assign(b.style, { left: l + 'px', top: tp + 'px', width: Math.max(0, w) + 'px', height: Math.max(0, h) + 'px' }); };
            if (box && s.mode === 'click') {
                set(bT, 0, 0, vw, box.t);
                set(bB, 0, box.b, vw, vh - box.b);
                set(bL, 0, box.t, box.l, box.b - box.t);
                set(bR, box.r, box.t, vw - box.r, box.b - box.t);
            } else {
                set(bT, 0, 0, vw, vh);
                bB.hidden = bL.hidden = bR.hidden = true;
            }
            // ふきだし: 枠の下に入れば下、入らなければ上。どちらも入らないときは、画面の下 (か上) に重ねる
            const pw = Math.min(380, vw - EDGE * 2);
            u.pop.style.width = pw + 'px';
            const ph = u.pop.offsetHeight;
            let left, top, side;
            if (!box) {
                left = (vw - pw) / 2;
                top = Math.max(EDGE, (vh - ph) / 2);
                side = 'none';
            } else {
                const below = vh - box.b - GAP - EDGE, above = box.t - GAP - EDGE;
                if (below >= ph) { top = box.b + GAP; side = 'below'; }
                else if (above >= ph) { top = box.t - GAP - ph; side = 'above'; }
                else {
                    // 上にも下にも入らないときは、重ねる。囲むものの上のはしが見えていて、下が画面の外に続くとき
                    // (背の高い結果のカードなど) は、下に重ねる (見出しを隠さないように)。下のはしだけ見えるときは、上に。
                    // どちらでもないときは、枠のかたよっていないほうに
                    side = 'none';
                    const cutTop = box.t <= 2.5, cutBottom = box.b >= vh - 2.5;
                    const atBottom = cutBottom !== cutTop ? cutBottom : (box.t + box.b) / 2 <= vh / 2;
                    top = atBottom ? Math.max(EDGE, vh - ph - EDGE) : EDGE;
                }
                const cx = (box.l + box.r) / 2;
                left = Math.min(Math.max(EDGE, cx - pw / 2), vw - pw - EDGE);
                u.arrow.style.left = Math.min(Math.max(18, cx - left), pw - 18) + 'px';
            }
            u.pop.dataset.side = side;
            u.pop.style.left = Math.round(left) + 'px';
            u.pop.style.top = Math.round(top) + 'px';
        }

        // 'click' の段: 囲んだボタンを押したら、ページのボタンの動きのあとで、次の段へ
        _click(e) {
            const s = this.cur;
            if (!this.active || !s || s.mode !== 'click') return;
            if (this.ui.L.contains(e.target)) return; // ふきだしのボタン
            const sel = s.click || s.target;
            let hit = false;
            if (typeof sel === 'string') hit = !!(e.target.closest && e.target.closest(sel));
            else { const t = find(sel); hit = !!(t && t.contains(e.target)); }
            if (!hit) return;
            setTimeout(() => { if (this.cur === s) this.next(); }, 0);
        }

        _key(e) {
            const s = this.cur;
            if (!this.active || !s || s.mode === 'wait' || this.ui.L.hidden) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.end('close');
                return;
            }
            if (e.key !== 'Tab') return;
            // キーボードでの移動は、ふきだしのボタン (と、押してもらうボタン) の中だけにする
            const u = this.ui;
            const list = [u.close, u.extra, u.next].filter((b) => !b.hidden);
            const ct = s.mode === 'click' ? this._clickTarget() : null;
            if (ct) list.unshift(ct);
            if (!list.length) return;
            e.preventDefault();
            e.stopPropagation();
            const i = list.indexOf(document.activeElement);
            const n = i < 0 ? list[0] : list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
            try { n.focus({ preventScroll: !!ct && n === ct }); } catch (err) { /* noop */ }
        }

        // 小さなふきだしで、場所を知らせる (「チュートリアルは、ここ（？）から見られます」など)。暗くしない
        static hint(target, text, { ms = 8000 } = {}) {
            const t = find(target);
            if (!t) return null;
            document.querySelectorAll('.gt-hint').forEach((h) => h.remove());
            const b = el('div', 'gt-hint', { role: 'status' });
            const p = el('span', 'gt-hint-text');
            p.textContent = text;
            const x = el('button', 'gt-hint-close', { type: 'button', 'aria-label': '閉じる', title: '閉じる' });
            x.textContent = '×';
            const a = el('div', 'gt-arrow', { 'aria-hidden': 'true' });
            b.append(p, x, a);
            document.body.appendChild(b);
            let raf = 0, timer = 0, last = '';
            const place = () => {
                if (!b.isConnected) return;
                const tt = find(t);
                if (!tt) { b.hidden = true; raf = requestAnimationFrame(place); return; }
                b.hidden = false;
                const r = tt.getBoundingClientRect();
                const vw = document.documentElement.clientWidth || window.innerWidth;
                const key = [r.left, r.bottom, vw].map(Math.round).join(',');
                if (key !== last) {
                    last = key;
                    const w = b.offsetWidth;
                    const cx = (r.left + r.right) / 2;
                    const left = Math.min(Math.max(EDGE, cx - w / 2), vw - w - EDGE);
                    b.style.left = Math.round(left) + 'px';
                    b.style.top = Math.round(r.bottom + GAP) + 'px';
                    a.style.left = Math.min(Math.max(14, cx - left), w - 14) + 'px';
                }
                raf = requestAnimationFrame(place);
            };
            // ほかのところを押したとき・Esc キーでも消す (知らせるだけなので、じゃまをしない)
            const onDown = (e) => { if (!b.contains(e.target)) close(); };
            const onKey = (e) => { if (e.key === 'Escape') close(); };
            const close = () => {
                cancelAnimationFrame(raf);
                clearTimeout(timer);
                document.removeEventListener('pointerdown', onDown, true);
                document.removeEventListener('keydown', onKey, true);
                b.remove();
            };
            x.addEventListener('click', close);
            document.addEventListener('pointerdown', onDown, true);
            document.addEventListener('keydown', onKey, true);
            place();
            timer = setTimeout(close, ms);
            return { close, el: b };
        }
    }

    window.GuidedTour = GuidedTour;
})();
