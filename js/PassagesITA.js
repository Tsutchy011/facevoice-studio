/**
 * PassagesITA.js
 * 音読の練習で読む文章のカタログ (区分 → 文章)。
 *
 *  - 定番・評価用 (classic): js/MoraCount.js の MoraCount.PASSAGES をそのまま使う
 *  - ITAコーパスから選んだ 50文 (Emotion 20文 + Recitation 30文) を、練習のねらいごとに 8つの区分に分けたもの
 *
 * ITAコーパスは、パブリックドメイン (Unlicense) の日本語テキストコーパス。 https://github.com/mmorise/ita-corpus
 *   小口純矢，金井郁也，小田恭央，齊藤剛史，森勢将雅：「ITAコーパス：パブリックドメインの音素バランス文からなる
 *   日本語テキストコーパスの構築と基礎評価」，情報処理学会研究報告，vol. 2021-MUS-131, no. 31, pp. 1-6, 2021.
 *
 * 読み (kana) について
 *   公式リポジトリの emotion_transcript_utf8.txt / recitation_transcript_utf8.txt の読みに合わせてある
 *   (例: R101 柄=え・尖端=せんたん、R242 飛沫=しぶき、R110 蒟蒻=こんにゃく、E075 競合力=きょうごうりょく、
 *    R158 住居=じゅうきょ、R016 笛の音=ふえのおと)。
 *   公式の読みは発音どおりのカタカナ (助詞の「は」→ワ、「へ」→エ、長音→ー、「という」→トユウ) なので、
 *   同じ読みを、ほかの課題文と同じふつうのひらがなの書き方に直した。モーラ数は、どちらの書き方でも同じになる。
 *   文と読みは、公式ファイルと機械的に突き合わせて作った。文を足すときも、公式の読みを確かめること。
 *
 * mora は MoraCount.count(kana) で数える。このファイルより先に js/MoraCount.js を読み込むこと。
 *
 * まとめて読むセット (2026-12-06 から)
 *   1文だけでは、話す速さや語尾の強さが安定しないので、ITAコーパスの区分ごとに、5文ほどずつのまとまりにして
 *   続けて読めるようにした (5文 → 1セット、6〜9文 → 2セット)。セットの id は set_<区分>_<番号>。
 *   画面では、文と文の間で改行して出す。モーラ数は、文のモーラ数の合計
 * Exported as global object for non-module usage
 */
window.PassagesITA = (function () {
    'use strict';

    const SOURCE = {
        name: 'ITAコーパス',
        license: 'パブリックドメイン / Unlicense',
        url: 'https://github.com/mmorise/ita-corpus',
        citation: '小口純矢，金井郁也，小田恭央，齊藤剛史，森勢将雅：「ITAコーパス：パブリックドメインの音素バランス文からなる日本語テキストコーパスの構築と基礎評価」，情報処理学会研究報告，vol. 2021-MUS-131, no. 31, pp. 1-6, 2021.'
    };

    // 区分 (画面に出す順)。note は、その区分の文を読むときの手がかり
    const CATEGORIES = [
        { id: 'classic', label: '定番・評価用', subset: 'classic', note: '' },
        { id: 'e1', label: '① 短文・ウォームアップ', subset: 'emotion', note: '短い文です。声の出だしを、はっきりさせて言います。' },
        { id: 'e2', label: '② 拗音・外来音（滑舌）', subset: 'emotion', note: '「シュ」「ティ」「ぴょ」などの音を、ひとつずつはっきり言います。' },
        { id: 'e3', label: '③ 中文・読点での区切り', subset: 'emotion', note: '読点（、）で軽く区切って、意味のまとまりを伝えます。' },
        { id: 'e4', label: '④ 長文・息継ぎと抑揚', subset: 'emotion', note: '長い文です。読点（、）で息をついで、抑揚をつけて読みます。' },
        { id: 'r5', label: '⑤ 擬音語・拗音（滑舌）', subset: 'recitation', note: '「ぴょん」「ヒュウヒュウ」などの音を、はずむように言います。' },
        { id: 'r6', label: '⑥ 日常の短文', subset: 'recitation', note: 'ふだんの話し方で、文の終わりまではっきり言います。' },
        { id: 'r7', label: '⑦ 中文・読点での区切り', subset: 'recitation', note: '読点（、）で区切って、落ち着いて読みます。' },
        { id: 'r8', label: '⑧ 長文・朗読', subset: 'recitation', note: '情景を思いうかべながら、ゆっくり朗読します。' },
        { id: 'custom', label: '自分の文章を使う', subset: 'custom', custom: true, note: '' }
    ];
    // 指導者・研究モードで、区分の名前に添える出どころ
    const SUBSET_LABEL = { classic: '', emotion: 'ITA Emotion', recitation: 'ITA Recitation', custom: '' };

    // [区分, 番号 (E = Emotion / R = Recitation), 公式の ID, 文, 読み]
    const ROWS = [
        ['e1', 'E001', 'EMOTION100_001', 'えっ嘘でしょ。', 'えっうそでしょ。'],
        ['e1', 'E017', 'EMOTION100_017', 'あっベルが鳴ってる。', 'あっべるがなってる。'],
        ['e1', 'E020', 'EMOTION100_020', 'ヒューズが飛んだ。', 'ひゅーずがとんだ。'],
        ['e1', 'E022', 'EMOTION100_022', '猫はにゃーにゃーと鳴く。', 'ねこはにゃーにゃーとなく。'],
        ['e1', 'E058', 'EMOTION100_058', 'すみません、この辺に詳しくないんです。', 'すみません、このへんにくわしくないんです。'],

        ['e2', 'E002', 'EMOTION100_002', 'シュヴァイツァーは見習うべき人間です。', 'しゅゔぁいつぁーはみならうべきにんげんです。'],
        ['e2', 'E004', 'EMOTION100_004', 'スティーヴはジェーンから手紙をもらった。', 'すてぃーゔはじぇーんからてがみをもらった。'],
        ['e2', 'E018', 'EMOTION100_018', '彼女は彼にぴょこんとおじぎをした。', 'かのじょはかれにぴょこんとおじぎをした。'],
        ['e2', 'E046', 'EMOTION100_046', 'サブマリンのペリスコープが、水中からにょっきり突き出ていた。', 'さぶまりんのぺりすこーぷが、すいちゅうからにょっきりつきでていた。'],
        ['e2', 'E078', 'EMOTION100_078', 'ぴゅうぴゅう風が吹きこんでくる。', 'ぴゅうぴゅうかぜがふきこんでくる。'],

        ['e3', 'E007', 'EMOTION100_007', '彼はピューマを慣らすのに、大いに骨を折った。', 'かれはぴゅーまをならすのに、おおいにほねをおった。'],
        ['e3', 'E025', 'EMOTION100_025', 'その会社の急速な成長は、その独特な戦略によるものだった。', 'そのかいしゃのきゅうそくなせいちょうは、そのどくとくなせんりゃくによるものだった。'],
        ['e3', 'E027', 'EMOTION100_027', '彼女はハンドバッグを開けて家の鍵を探してみたが、見つからなかった。', 'かのじょははんどばっぐをあけていえのかぎをさがしてみたが、みつからなかった。'],
        ['e3', 'E044', 'EMOTION100_044', 'この丘からは何百万という星が見える。', 'このおかからはなんびゃくまんというほしがみえる。'],
        ['e3', 'E062', 'EMOTION100_062', '彼女の魅力は言葉では表現できない、とその芸術家は叫んだ。', 'かのじょのみりょくはことばではひょうげんできない、とそのげいじゅつかはさけんだ。'],

        ['e4', 'E006', 'EMOTION100_006', 'ストラットフォード・オン・エイヴォンは、シェイクスピアの生まれたところですが、毎年多くの観光客が訪れます。', 'すとらっとふぉーどおんえいゔぉんは、しぇいくすぴあのうまれたところですが、まいとしおおくのかんこうきゃくがおとずれます。'],
        ['e4', 'E055', 'EMOTION100_055', 'その数百年後に、フォークが西洋のテーブルに現れることになるが、ただちに受け入れられたわけではなかった。', 'そのすうひゃくねんごに、ふぉーくがせいようのてーぶるにあらわれることになるが、ただちにうけいれられたわけではなかった。'],
        ['e4', 'E063', 'EMOTION100_063', '事象として簡単なことを、いかにも難しそうに表現する人は、あまり頭がよさそうではない。', 'じしょうとしてかんたんなことを、いかにもむずかしそうにひょうげんするひとは、あまりあたまがよさそうではない。'],
        ['e4', 'E065', 'EMOTION100_065', 'そんなに慌てて運転して、一体どこへ行こうってんだよ。', 'そんなにあわててうんてんして、いったいどこへいこうってんだよ。'],
        ['e4', 'E075', 'EMOTION100_075', '弊社のエンジニアが日本国内で販売されている同様の製品と仕様を比較した結果、非常に競合力があると判断いたしました。', 'へいしゃのえんじにあがにほんこくないではんばいされているどうようのせいひんとしようをひかくしたけっか、ひじょうにきょうごうりょくがあるとはんだんいたしました。'],

        ['r5', 'R016', 'RECITATION324_016', '笛の音がなるとウサギのキッドが早速ぴょんと跳ねた。', 'ふえのおとがなるとうさぎのきっどがさっそくぴょんとはねた。'],
        ['r5', 'R051', 'RECITATION324_051', '蛙がピョコピョコ飛び回っています。', 'かえるがぴょこぴょことびまわっています。'],
        ['r5', 'R075', 'RECITATION324_075', '指をくわえてぴゅーと一声口笛を吹いた。', 'ゆびをくわえてぴゅーとひとこえくちぶえをふいた。'],
        ['r5', 'R148', 'RECITATION324_148', '夜に吹く風のヒュウヒュウという音が私を不安にさせる。', 'よるにふくかぜのひゅうひゅうというおとがわたしをふあんにさせる。'],
        ['r5', 'R153', 'RECITATION324_153', '連中はリビングでぺちゃくちゃ喋って、警戒していない。', 'れんちゅうはりびんぐでぺちゃくちゃしゃべって、けいかいしていない。'],
        ['r5', 'R163', 'RECITATION324_163', '雨がぽつぽつ降りだした。', 'あめがぽつぽつふりだした。'],
        ['r5', 'R228', 'RECITATION324_228', 'どこからかパチパチと音が聞こえる。', 'どこからかぱちぱちとおとがきこえる。'],
        ['r5', 'R303', 'RECITATION324_303', 'キュキュッと鳴らした靴でパスを出した。', 'きゅきゅっとならしたくつでぱすをだした。'],

        ['r6', 'R018', 'RECITATION324_018', '目標は一等賞です。', 'もくひょうはいっとうしょうです。'],
        ['r6', 'R109', 'RECITATION324_109', '是非お話させて頂きたいと思います。', 'ぜひおはなしさせていただきたいとおもいます。'],
        ['r6', 'R110', 'RECITATION324_110', 'お隣さんが蒟蒻を持っていらっしゃる。', 'おとなりさんがこんにゃくをもっていらっしゃる。'],
        ['r6', 'R137', 'RECITATION324_137', '読み進むにつれ、ますます興味が湧いた。', 'よみすすむにつれ、ますますきょうみがわいた。'],
        ['r6', 'R173', 'RECITATION324_173', 'レインボーブリッジは東京の名所。', 'れいんぼーぶりっじはとうきょうのめいしょ。'],
        ['r6', 'R227', 'RECITATION324_227', '行楽シーズンの京都は人でいっぱい。', 'こうらくしーずんのきょうとはひとでいっぱい。'],
        ['r6', 'R238', 'RECITATION324_238', '海沿いの旅館は眺めがいい。', 'うみぞいのりょかんはながめがいい。'],
        ['r6', 'R253', 'RECITATION324_253', '彼女と一緒にいると落ち着きます。', 'かのじょといっしょにいるとおちつきます。'],
        ['r6', 'R264', 'RECITATION324_264', 'ストレスは適度に発散しましょう。', 'すとれすはてきどにはっさんしましょう。'],

        ['r7', 'R072', 'RECITATION324_072', '突拍子もない話だが、決して嘘ではない。', 'とっぴょうしもないはなしだが、けっしてうそではない。'],
        ['r7', 'R100', 'RECITATION324_100', '小さい星をたくさん描いた、水飲みグラスはよくある。', 'ちいさいほしをたくさんえがいた、みずのみぐらすはよくある。'],
        ['r7', 'R182', 'RECITATION324_182', 'のぼせないように入浴するにはお湯の量と温度が大事。', 'のぼせないようににゅうよくするにはおゆのりょうとおんどがだいじ。'],
        ['r7', 'R195', 'RECITATION324_195', '深海魚は見た目は悪いがおいしいことが多い。', 'しんかいぎょはみためはわるいがおいしいことがおおい。'],
        ['r7', 'R222', 'RECITATION324_222', '今まで明るかった二階の窓は、急にまっくらになってしまいました。', 'いままであかるかったにかいのまどは、きゅうにまっくらになってしまいました。'],
        ['r7', 'R293', 'RECITATION324_293', '放課後の音楽室で、高音を頑張って出した。', 'ほうかごのおんがくしつで、こうおんをがんばってだした。'],
        ['r7', 'R311', 'RECITATION324_311', '普通、初級者では、高音を伸ばすことはできない。', 'ふつう、しょきゅうしゃでは、こうおんをのばすことはできない。'],

        ['r8', 'R101', 'RECITATION324_101', '柄は、猫の尻尾でもあるように、尖端をぶるぶると震わせながら、動いていく。', 'えは、ねこのしっぽでもあるように、せんたんをぶるぶるとふるわせながら、うごいていく。'],
        ['r8', 'R158', 'RECITATION324_158', 'わたしの家ばかりでなく、近所の住居といわず、商店といわず、バラックの家々ではみな草花を植えている。', 'わたしのいえばかりでなく、きんじょのじゅうきょといわず、しょうてんといわず、ばらっくのいえいえではみなくさばなをうえている。'],
        ['r8', 'R165', 'RECITATION324_165', '姫や侍女たちが、キンポウゲやタンポポの花を持って、彼の方へ駆け寄っていった。', 'ひめやじじょたちが、きんぽうげやたんぽぽのはなをもって、かれのほうへかけよっていった。'],
        ['r8', 'R242', 'RECITATION324_242', '北海の荒波は、その氷の絶壁の根を噛んで、激しく飛沫を散らしている。', 'ほっかいのあらなみは、そのこおりのぜっぺきのねをかんで、はげしくしぶきをちらしている。'],
        ['r8', 'R257', 'RECITATION324_257', 'こんなことを言いながら、気の短いおじいさんは下駄を突っかけて、そそくさと出て行ってしまった。', 'こんなことをいいながら、きのみじかいおじいさんはげたをつっかけて、そそくさとでていってしまった。'],
        ['r8', 'R299', 'RECITATION324_299', '母は、サフランライスと、さつまいもの入ったシチューと、ポトフをハフハフしながら食べた。', 'ははは、さふらんらいすと、さつまいものはいったしちゅーと、ぽとふをはふはふしながらたべた。'],
    ];

    const count = (kana) => (window.MoraCount ? window.MoraCount.count(kana) : 0);
    const categoryById = (id) => CATEGORIES.find(c => c.id === id) || null;

    /** 一覧に出す短い名前 (文のはじめの部分) */
    function shortTitle(text, max = 14) {
        const t = String(text).replace(/\s+/g, ' ').replace(/[。．.]$/, '');
        return t.length > max ? t.slice(0, max - 1) + '…' : t;
    }

    const ITA = ROWS.map(([category, itaId, itaName, text, kana]) => {
        const cat = categoryById(category);
        return {
            id: 'ita_' + itaId.toLowerCase(),
            itaId, itaName,
            subset: cat.subset,
            category, categoryLabel: cat.label,
            title: shortTitle(text), text, kana,
            mora: count(kana),
            note: cat.note
        };
    });

    /** 定番の文章 (MoraCount.PASSAGES)。区分の情報がなければ補う */
    function classics() {
        const list = (window.MoraCount && window.MoraCount.PASSAGES) || [];
        const cat = categoryById('classic');
        for (const p of list) {
            if (!p.category) { p.category = 'classic'; p.categoryLabel = cat.label; p.subset = 'classic'; p.itaId = null; }
        }
        return list;
    }

    /** すべての文章 (定番 + ITA) */
    const all = () => classics().concat(ITA);
    /** その区分の文章 */
    const list = (categoryId) => all().filter(p => p.category === categoryId);

    // ---- まとめて読むセット ----
    const SET_SIZE = 5;
    /** 文を、SET_SIZE 文ほどずつ、なるべく同じ数に分ける (8文 → 4・4、9文 → 5・4、6文 → 3・3) */
    function chunk(items, size = SET_SIZE) {
        const n = Math.max(1, Math.ceil(items.length / size));
        const base = Math.floor(items.length / n), extra = items.length % n;
        const out = [];
        let k = 0;
        for (let i = 0; i < n; i++) {
            const len = base + (i < extra ? 1 : 0);
            out.push(items.slice(k, k + len));
            k += len;
        }
        return out.filter(g => g.length);
    }
    /**
     * いくつかの文を、続けて読む1つの文章にする。items: 文 (ITA などの文章の形)。
     * countWord: 数え方 ('文' / 'つ')。画面では、文ごとに改行する
     */
    function makeSet(id, title, items, extra = {}) {
        const ita = items.filter(p => p.itaId).map(p => p.itaId);
        return Object.assign({
            id, title, label: title,
            text: items.map(p => p.text).join('\n'),
            kana: items.map(p => p.kana || '').join('、'),
            mora: items.reduce((s, p) => s + (p.mora || 0), 0),
            items, isSet: true, countWord: '文',
            itaId: null, itaName: null,
            // ITAコーパスの番号を + でつないだもの (研究用の CSV の ita_id に出す)
            itaIds: ita.length ? ita.join('+') : null,
            source: ita.length ? 'ITAコーパス（パブリックドメイン）' : null
        }, extra);
    }
    const SETS = CATEGORIES.filter(c => c.subset === 'emotion' || c.subset === 'recitation').flatMap(c => {
        const groups = chunk(ITA.filter(p => p.category === c.id));
        return groups.map((g, i) => makeSet(`set_${c.id}_${i + 1}`,
            groups.length > 1 ? `まとめて読む ${i + 1}（${g.length}文）` : `まとめて読む（${g.length}文）`, g,
            { category: c.id, categoryLabel: c.label, subset: c.subset, note: c.note }));
    });
    /** その区分の、まとめて読むセット (定番・評価用と、自分の文章には、ない) */
    const sets = (categoryId) => SETS.filter(s => s.category === categoryId);
    /** id から文章 (まとめて読むセットも) をさがす (なければ null) */
    const find = (id) => all().find(p => p.id === id) || SETS.find(p => p.id === id) || null;

    /** その区分から1つ選ぶ。exceptId と同じ文は、ほかに文があれば選ばない */
    function random(categoryId, exceptId = null) {
        const items = list(categoryId);
        if (!items.length) return null;
        const pool = items.length > 1 ? items.filter(p => p.id !== exceptId) : items;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    return { SOURCE, CATEGORIES, SUBSET_LABEL, ITA, SETS, all, list, sets, find, categoryById, random, shortTitle, chunk, makeSet };
})();
