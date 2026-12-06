/**
 * MoraCount.js
 * 課題文のモーラ数を数える。数え方はサイト内の「日本語モーラカウンター」(index/Demo/Mora_counter.html) と同じ規則
 * (拗音と、「ふぁ」「てぃ」「とぅ」「ふゅ」「くゎ」などの外来音は1モーラ、「っ」「ん」「ー」も1モーラ)。
 * 規則を変えるときは、もう一方も合わせて変えること。
 * 「ねぇ」「なぁ」のように音をのばす小さい字は、1モーラとして数える。
 * 漢字を含む文章は kuromoji.js で読みを求める (初回のみ辞書を読み込む)。
 *
 * PASSAGES は、定番の課題文 (区分 classic)。ITAコーパスの文は js/PassagesITA.js にあり、
 * そちらが、このファイルの count() でモーラ数を数える (このファイルを先に読み込むこと)。
 * Exported as global object for non-module usage
 */
window.MoraCount = (function () {
    'use strict';

    const c1 = '[うくすつぬふむゆるぐずづぶぷゔ][ぁぃぇぉ]';
    const c2 = '[いきしちにひみりぎじぢびぴ][ゃゅぇょ]';
    const c3 = '[てで][ぃゃゅょ]';
    const c5 = '[とど]ぅ';
    const c6 = '[ふゔ][ゃゅょ]';   // 「ふゅ」「ゔゅ」など
    const c7 = '[くぐ]ゎ';         // 「くゎ」「ぐゎ」
    const c4 = '[ぁ-んーゔ]';
    const moraRegex = new RegExp(`(${c1}|${c2}|${c3}|${c5}|${c6}|${c7}|${c4})`, 'g');

    const KUROMOJI_SRC = 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/build/kuromoji.js';
    // 辞書は、サイトの assets/dict/ にあるもの (日本語モーラカウンターと同じ) を使う。ページからの相対パス。
    // kuromoji は dicPath の「https://」を「https:/」に縮めてしまうので、ほかのサイトの URL は指定できない
    const KUROMOJI_DICT = 'assets/dict/';

    function kataToHira(str) {
        return String(str).replace(/[ァ-ヶ]/g, (m) => String.fromCharCode(m.charCodeAt(0) - 0x60));
    }

    /** ひらがな・カタカナの文字列のモーラ数 */
    function count(kana) {
        // 「う゛」(う+濁点) と書かれた文字は、1文字の ゔ にそろえる (サイトのモーラカウンターと同じ)
        const m = kataToHira(kana).replace(/う[゛\u3099]/g, 'ゔ').match(moraRegex);
        return m ? m.length : 0;
    }

    function hasKanji(text) {
        return /[㐀-䶿一-鿿豈-﫿々〆ヵヶ]/.test(text);
    }

    let tokenizerPromise = null;
    function loadTokenizer() {
        if (tokenizerPromise) return tokenizerPromise;
        tokenizerPromise = new Promise((resolve, reject) => {
            const build = () => {
                // 辞書が見つからないとき、kuromoji は空の辞書のまま読みを調べて、ページが止まることがある。先に確かめる
                fetch(KUROMOJI_DICT + 'base.dat.gz', { method: 'HEAD' }).then((res) => {
                    if (!res.ok) throw new Error(`辞書が見つかりません (${res.status})`);
                    window.kuromoji.builder({ dicPath: KUROMOJI_DICT }).build((err, tokenizer) => {
                        if (err) reject(err); else resolve(tokenizer);
                    });
                }).catch(reject);
            };
            if (window.kuromoji) { build(); return; }
            const s = document.createElement('script');
            s.src = KUROMOJI_SRC;
            s.async = true;
            s.onload = build;
            s.onerror = () => reject(new Error('kuromoji.js を読み込めませんでした'));
            document.head.appendChild(s);
        });
        tokenizerPromise.catch(() => { tokenizerPromise = null; });
        return tokenizerPromise;
    }

    /** 文章の読み (ひらがな) */
    async function toKana(text) {
        if (!hasKanji(text)) return kataToHira(text);
        const tokenizer = await loadTokenizer();
        return tokenizer.tokenize(text).map(t => kataToHira(t.reading || t.surface_form)).join('');
    }

    /** 文章のモーラ数と読み */
    async function countText(text) {
        const kana = await toKana(text);
        return { kana, count: count(kana) };
    }

    // 組み込みの課題文 (定番・評価用)。読みを持たせているので辞書なしで数えられる。
    // 最初の文章が、はじめて使うときの既定になる。id は練習の記録にも残るので、使い回さない
    // (2026-12-05 に「散歩の話」(walk) と「研究紹介」(presentation) を外した。同じ id は、ほかの文章に使わない)
    //
    // 評価用の文 (evalItem: ①〜⑤) は、ボイストレーニングの台本 (話し方レッスン 全4回) で、
    // レッスンの前後に録音する文。①〜④は毎回同じで、⑤は回ごとにちがう (evalLesson: 第何回か)。
    // ④⑤は NTT-AT の音素バランス文から選んだ文 (source)。「一昨日」は「おととい」と読む。
    // label: 一覧に出す名前。title: 結果などに出す名前
    const EVAL_NOTE = 'レッスンの前後に読む評価用の文です。ふだんの話す速さで読みます。';
    const NTT_AT = 'NTT-AT 音素バランス文';
    const PASSAGES = [
        {
            id: 'gojuon',
            title: '五十音 (北原白秋) より',
            note: '発声練習の定番。口の形をはっきり変えて読みます。',
            text: 'あめんぼ あかいな あいうえお\nうきもに こえびも およいでる\nかきのき くりのき かきくけこ\nきつつき こつこつ かれけやき\nささげに すをかけ さしすせそ\nそのうお あさせで さしました',
            kana: 'あめんぼ あかいな あいうえお うきもに こえびも およいでる かきのき くりのき かきくけこ きつつき こつこつ かれけやき ささげに すをかけ さしすせそ そのうお あさせで さしました'
        },
        {
            // id は以前の「あおいそら」のまま (これまでの記録とくらべられるように)
            id: 'aoisora', evalItem: 1,
            label: '評価① 青い空', title: '青い空', note: EVAL_NOTE,
            text: '青い空', kana: 'あおいそら'
        },
        {
            id: 'eval2', evalItem: 2,
            label: '評価② あなたは一昨日うちで映画を観ました', title: 'あなたは一昨日うちで映画を観ました', note: EVAL_NOTE,
            text: 'あなたは一昨日うちで映画を観ました', kana: 'あなたはおとというちでえいがをみました'
        },
        {
            id: 'eval3', evalItem: 3,
            label: '評価③ 青い海へ行こう', title: '青い海へ行こう', note: EVAL_NOTE,
            text: '青い海へ行こう', kana: 'あおいうみへいこう'
        },
        {
            id: 'eval4', evalItem: 4, source: NTT_AT,
            label: '評価④ 社員食堂の手打ちソバや…', title: '社員食堂の手打ちソバや…', note: EVAL_NOTE,
            text: '社員食堂の手打ちソバやうどんも、安くてうまいと評判だ。',
            kana: 'しゃいんしょくどうのてうちそばやうどんも、やすくてうまいとひょうばんだ。'
        },
        {
            id: 'eval5_1', evalItem: 5, evalLesson: 1, source: NTT_AT,
            label: '評価⑤ 第1回 現在、サザエさんの…', title: '現在、サザエさんの似顔絵…', note: EVAL_NOTE,
            text: '現在、サザエさんの似顔絵コンテストの作品も、募集中です。',
            kana: 'げんざい、さざえさんのにがおえこんてすとのさくひんも、ぼしゅうちゅうです。'
        },
        {
            id: 'eval5_2', evalItem: 5, evalLesson: 2, source: NTT_AT,
            label: '評価⑤ 第2回 同時に、金権腐敗の…', title: '同時に、金権腐敗の政治を…', note: EVAL_NOTE,
            text: '同時に、金権腐敗の政治をなくす出発点になると、意義づけた。',
            kana: 'どうじに、きんけんふはいのせいじをなくすしゅっぱつてんになると、いぎづけた。'
        },
        {
            id: 'eval5_3', evalItem: 5, evalLesson: 3, source: NTT_AT,
            label: '評価⑤ 第3回 試験前には、月給外の…', title: '試験前には、月給外の補習…', note: EVAL_NOTE,
            text: '試験前には、月給外の補習授業をするほど熱心である。',
            kana: 'しけんまえには、げっきゅうがいのほしゅうじゅぎょうをするほどねっしんである。'
        },
        {
            id: 'eval5_4', evalItem: 5, evalLesson: 4, source: NTT_AT,
            label: '評価⑤ 第4回 やはり、デザイン会社…', title: 'やはり、デザイン会社など…', note: EVAL_NOTE,
            text: 'やはり、デザイン会社などサービス分野への進出が、目立つという。',
            kana: 'やはり、でざいんがいしゃなどさーびすぶんやへのしんしゅつが、めだつという。'
        }
    ];
    // 評価用の5文 (①〜④ と、その回の⑤)。lesson: 第何回か (1〜4)
    function evalSet(lesson) {
        const n = Math.min(4, Math.max(1, Math.round(Number(lesson)) || 1));
        return [1, 2, 3, 4].map(i => PASSAGES.find(p => p.evalItem === i))
            .concat(PASSAGES.find(p => p.evalItem === 5 && p.evalLesson === n));
    }
    for (const p of PASSAGES) {
        p.mora = count(p.kana);
        // js/PassagesITA.js の文章と同じ形にそろえる
        p.category = 'classic';
        p.categoryLabel = '定番・評価用';
        p.subset = 'classic';
        p.itaId = null;
    }

    return { count, countText, toKana, hasKanji, kataToHira, loadTokenizer, PASSAGES, evalSet };
})();
