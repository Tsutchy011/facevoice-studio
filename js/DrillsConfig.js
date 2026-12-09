/**
 * DrillsConfig.js
 * ボイストレーニングの台本 (話し方レッスン 全4回) に沿った各種ドリルの定義。
 *  - 呼吸（腹式呼吸: 細く長く息を吐く。吐いた時間は自己申告）
 *  - 口の開け方（姿勢チェック・ストレッチ・開け方くらべ）。母音ごとの口の形の目安は、台本にないので 2026-12-06 にやめた
 *  - 口の測り方「一人ひとりに合わせる」(口の動ける範囲のはかり方と、判定の目安)
 *  - 滑舌・五十音（滑舌シートの「あえいうえおあお」10行と拗音・プリセット・テンポガイド・くり返し・早口ことば）
 *  - 抑揚・共鳴（音の階段・カエルの歌・ことばの抑揚のなぞり、表現比べ、ハミング）
 * Exported as global object for non-module usage
 */
window.DrillsConfig = (function () {
    'use strict';

    // ---- 0. 呼吸 (腹式呼吸) ----
    // 台本: 姿勢を保ったまま、口から細く長く、一定の強さで息を吐く。40秒以上を目標に3セット。
    // 息の音は小さく、マイクでは確かめにくいので、吐いた時間は自分で押して知らせる (自己申告)
    const BREATH = {
        sets: 3,
        targetSec: 40,
        minSec: 1,     // これより短いときは、押しまちがいとして数えない
        maxSec: 120,   // これより長いときは、「吐き終わった」の押し忘れとして数えない
        concealAfterSec: 10, // 2回目と3回目は、これをこえたら時間をかくす (時計を見ずに吐ききる。時間は吐き終わってから出す)
        tips: [
            '息が途切れたり、強くなったり弱くなったりしないように、一定の強さで吐きます。強い息ではなく、やさしく細く吐くのがコツです。',
            'イメージしにくいときは、壁に手を当てて軽く押しながら吐いてみましょう。お腹に自然と力が入ります。',
            'ストローをくわえて吐くと、息の量を一定にしやすくなります。'
        ]
    };

    // ---- 1. 口の開け方 ----
    // 姿勢の目安 (台本の「姿勢チェック」)。最後の1つは、カメラで口の形をはかるため
    const POSTURE_CHECKLIST = [
        '椅子に浅めに座り、足を床につける（足は組まない）',
        'おへそのあたりに軽く力を入れ、反り腰にしない',
        '肩をストンと落とし、胸を張りすぎない',
        'あごを軽く引き、頭のてっぺんが糸で上に引っぱられるイメージ',
        'カメラを正面から見る'
    ];

    const MOUTH_STRETCH_ORDER = ['あ', 'い', 'う', 'え', 'お', 'あ', 'い', 'う', 'え', 'お'];
    const MOUTH_STRETCH_HOLD_MS = 2000;

    // 口の測り方「一人ひとりに合わせる」(設定の「くわしい設定」で選ぶ。くわしく測りたいとき向け)。
    // 標準の測り方は、口の大きさを目幅で割るだけなので、口の大きさや動き方の個人差が残る。
    // そこで、はじめにその人の口の動ける範囲を4つの形ではかり、いちばん大きく動かしたときを 100 として数値と判定を出す。
    //  - prompt: はかるときに大きく出す字 (口の形の目印)。text: そのときの案内
    //  - skipSec: 形を作るまでの、はじめの時間 (はかるのに使わない)
    //  - minSpan: これより動きが小さいときは、うまくはかれなかったとして、はかり直してもらう (標準の目盛り。spread・round は口幅/目幅の差)
    //  - judge: 判定の目安 (仮の値)。その人の動ける範囲を 100 とした割合
    const MOUTH_CAL = {
        steps: [
            { key: 'rest', prompt: 'ん', label: '閉じた口', text: '力を抜いて、口を軽く閉じます', sec: 3 },
            { key: 'open', prompt: 'あ', label: 'たてに大きく', text: 'あくびのように、口をたてに大きく開けます', sec: 3 },
            { key: 'spread', prompt: 'い', label: '横に引く', text: '口のはしを、横にいっぱい引きます', sec: 3 },
            { key: 'round', prompt: 'う', label: 'すぼめる', text: 'くちびるを丸めて、前に出します', sec: 3 }
        ],
        skipSec: 1,
        minSpan: { v: 15, j: 10, r: 10, spread: 0.02, round: 0.015 },
        judge: {
            stretch: [50, 25],   // ストレッチ: 口の動きの大きさ (◎ / ○ の下限)
            artic: [40, 20],     // 五十音・滑舌フレーズ: 口の動きの大きさ
            openDiff: [25, 10],  // 開け方くらべ: 2回目と1回目の、口のたての開きの差
            humClosed: 10,       // ハミング: 「んー」で、口のたての開きがこれ以下なら「閉じた」
            humOpen: 30          // ハミング: 「あー」で、これ以上なら「開けた」
        }
    };

    // 開け方くらべ (台本 第2回「口の開け方」): 小さく閉じ気味の口と、たてに大きく開けた口で「あー」を録り、響きをくらべる。
    // 変化が分かりやすいように、小さい口を1回目にする
    const OPEN_COMPARE = {
        vowel: 'あ',
        step1: '口を小さく、閉じ気味にして「あー」',
        step2: 'あくびをするときのように、口をたてに大きく開けて「あー」',
        short1: '小さい口',
        short2: 'たてに大きく',
        holdSec: 3
    };

    // ---- 2. 滑舌・五十音（滑舌シートの「あえいうえおあお」パターン） ----
    // あ行〜わ行の10行と、拗音の3行は、台本の滑舌シートのとおり。ぱ行はシートにはない (選べるように残す)
    const ARTIC_ROWS = [
        { id: 'a', label: 'あ行', chars: ['あ', 'え', 'い', 'う', 'え', 'お', 'あ', 'お'], sibilant: false },
        { id: 'ka', label: 'か行', chars: ['か', 'け', 'き', 'く', 'け', 'こ', 'か', 'こ'], sibilant: false },
        { id: 'sa', label: 'さ行', chars: ['さ', 'せ', 'し', 'す', 'せ', 'そ', 'さ', 'そ'], sibilant: true },
        { id: 'ta', label: 'た行', chars: ['た', 'て', 'ち', 'つ', 'て', 'と', 'た', 'と'], sibilant: false },
        { id: 'na', label: 'な行', chars: ['な', 'ね', 'に', 'ぬ', 'ね', 'の', 'な', 'の'], sibilant: false },
        { id: 'ha', label: 'は行', chars: ['は', 'へ', 'ひ', 'ふ', 'へ', 'ほ', 'は', 'ほ'], sibilant: false },
        { id: 'ma', label: 'ま行', chars: ['ま', 'め', 'み', 'む', 'め', 'も', 'ま', 'も'], sibilant: false },
        { id: 'ya', label: 'や行', chars: ['や', 'え', 'い', 'ゆ', 'え', 'よ', 'や', 'よ'], sibilant: false },
        { id: 'ra', label: 'ら行', chars: ['ら', 'れ', 'り', 'る', 'れ', 'ろ', 'ら', 'ろ'], sibilant: false },
        { id: 'wa', label: 'わ行', chars: ['わ', 'え', 'い', 'う', 'え', 'お', 'わ', 'お'], sibilant: false },
        { id: 'yo1', label: 'しゃ・ちゃ・にゃ', chars: ['しゃ', 'しゅ', 'しょ', 'ちゃ', 'ちゅ', 'ちょ', 'にゃ', 'にゅ', 'にょ'], sibilant: true, youon: true },
        { id: 'yo2', label: 'ひゃ・みゃ・りゃ', chars: ['ひゃ', 'ひゅ', 'ひょ', 'みゃ', 'みゅ', 'みょ', 'りゃ', 'りゅ', 'りょ'], sibilant: false, youon: true },
        { id: 'yo3', label: 'ぎゃ・じゃ・びゃ', chars: ['ぎゃ', 'ぎゅ', 'ぎょ', 'じゃ', 'じゅ', 'じょ', 'びゃ', 'びゅ', 'びょ'], sibilant: true, youon: true },
        { id: 'pa', label: 'ぱ行', chars: ['ぱ', 'ぺ', 'ぴ', 'ぷ', 'ぺ', 'ぽ', 'ぱ', 'ぽ'], sibilant: false }
    ];
    const SHEET_ROW_IDS = ['a', 'ka', 'sa', 'ta', 'na', 'ha', 'ma', 'ya', 'ra', 'wa', 'yo1', 'yo2', 'yo3'];

    // 行のセット。行は、セットを選んだあとも、1つずつ足したり外したりできる。
    // 「自由に選ぶ」は、選んだ行をいったん空にして、好きな行を好きなだけ選ぶ (以前の「1行だけ選ぶ」の代わり)
    const ARTIC_PRESETS = [
        { id: 'basic', label: '基本5行（あ・か・さ・た・ら）', rows: ['a', 'ka', 'sa', 'ta', 'ra'] },
        { id: 'sara', label: 'さ行・ら行重点', rows: ['sa', 'ra', 'ta', 'na'] },
        { id: 'all', label: '滑舌シートの全部（あ〜わ行と拗音）', rows: SHEET_ROW_IDS },
        { id: 'free', label: '自由に選ぶ', rows: null }
    ];

    // 台本は「速さより、はっきり」なので、速めのテンポはない (2026-12-05 に外した。以前の設定は「ふつう」にする)
    const ARTIC_TEMPOS = {
        slow: { id: 'slow', label: 'ゆっくり', stepMs: 850, bpm: 70 },
        normal: { id: 'normal', label: 'ふつう', stepMs: 600, bpm: 100 },
        free: { id: 'free', label: '自由ペース', stepMs: null, bpm: null }
    };
    const ROW_GAP_MS = 1500;
    // 1行を何回続けて言うか (台本は「5回ずつ、ゆっくり」)
    const ARTIC_REPS = [1, 3, 5];

    // 早口ことば (台本 第4回「滑舌トレーニング2」)。速さを競わず、ゆっくり正確に読む
    const TONGUE_TWISTERS = [
        { id: 'tw_kyaku', text: '隣の客はよく柿食う客だ', kana: 'となりのきゃくはよくかきくうきゃくだ' },
        { id: 'tw_makigami', text: '赤巻紙、青巻紙、黄巻紙', kana: 'あかまきがみ、あおまきがみ、きまきがみ' },
        { id: 'tw_namamugi', text: '生麦、生米、生卵', kana: 'なまむぎ、なまごめ、なまたまご' }
    ].map(p => Object.assign(p, {
        title: p.text,
        note: '速さを競わず、ゆっくり、ひと音ずつはっきり読みます。',
        mora: window.MoraCount ? window.MoraCount.count(p.kana) : 0,
        category: 'twister', categoryLabel: '早口ことば', subset: 'twister', itaId: null
    }));

    // 滑舌トレーニングシート (レッスンで使う紙。2026-12-09 に PDF をもらった) の早口ことば。
    // 「滑舌チャレンジ」の5つ (=「早口言葉バリエーション集」の「定番・音の切り替えトレーニング」と同じ) と、
    // バリエーション集の4つの分類を、それぞれ1つのまとまりにする。文字はシートのとおり。
    // kana はモーラ数を数えるための読み。シートに読みがない文は、ふつうの読みにした (白酒 = しろざけ、診療所 = しんりょうじょ など)
    const SHEET_PHRASE_GROUPS = [
        {
            id: 'ph_sheet_std', title: '滑舌チャレンジ',
            items: [
                ['sh_namamugi', '生麦生米生卵', 'なまむぎなまごめなまたまご'],
                ['sh_makigami', '赤巻紙青巻紙黄巻紙', 'あかまきがみあおまきがみきまきがみ'],
                ['sh_kyaku', '隣の客はよく柿食う客だ', 'となりのきゃくはよくかきくうきゃくだ'],
                ['sh_tokkyo', '東京特許許可局', 'とうきょうとっきょきょかきょく'],
                ['sh_basugasu', 'バスガス爆発', 'ばすがすばくはつ']
            ]
        },
        {
            id: 'ph_sheet_plosive', title: '破裂音・濁音を鍛える',
            items: [
                ['sh_bobu', '僕ボブ、バナナの瓶をバスでばらまく', 'ぼくぼぶ、ばななのびんをばすでばらまく'],
                ['sh_boots', '僕のブーツはボロボロブーツ', 'ぼくのぶーつはぼろぼろぶーつ'],
                ['sh_byobu', '坊主が屏風に上手に坊主の絵を描いた', 'ぼうずがびょうぶにじょうずにぼうずのえをかいた'],
                ['sh_kani', '噛むとよく噛むカニ', 'かむとよくかむかに'],
                ['sh_gomi', 'ゴミごみ箱 ごちゃごちゃ ゴミ箱 ごみ', 'ごみごみばこごちゃごちゃごみばこごみ']
            ]
        },
        {
            id: 'ph_sheet_ra', title: 'ラ行・巻き舌を明瞭に',
            items: [
                ['sh_rule', 'あのラリルレロはルール違反', 'あのらりるれろはるーるいはん'],
                ['sh_rarirure', 'ラリルレロ、ララリルロ、ルルレロラ', 'らりるれろ、ららりるろ、るるれろら'],
                ['sh_rola', 'ローラがルアーでアロワナを釣った', 'ろーらがるあーであろわなをつった'],
                ['sh_roba', '長老ロバ、ろくろを回す', 'ちょうろうろば、ろくろをまわす']
            ]
        },
        {
            id: 'ph_sheet_sa', title: 'サ行・シャ行をクリアに',
            items: [
                ['sh_shinsatsu', '新設診療所 診察室 視察中', 'しんせつしんりょうじょしんさつしつしさつちゅう'],
                ['sh_shirozake', '白酒好きの清酒好き', 'しろざけずきのせいしゅずき'],
                ['sh_shosha', '書写山の書写生', 'しょしゃざんのしょしゃせい'],
                ['sh_shussha', '出社初日、出張準備中', 'しゅっしゃしょにち、しゅっちょうじゅんびちゅう']
            ]
        },
        {
            id: 'ph_sheet_long', title: '長文・チャレンジ系',
            items: [
                ['sh_takegaki', '隣の竹垣に竹立てかけたのは、竹立てかけたかったから竹立てかけたのです',
                    'となりのたけがきにたけたてかけたのは、たけたてかけたかったからたけたてかけたのです'],
                ['sh_majutsu', '魔術師魔術修行中', 'まじゅつしまじゅつしゅぎょうちゅう'],
                ['sh_pajama', '赤パジャマ青パジャマ黄パジャマ', 'あかぱじゃまあおぱじゃまきぱじゃま'],
                ['sh_kisha', '貴社の記者が汽車で帰社した', 'きしゃのきしゃがきしゃできしゃした'],
                ['sh_kugi', 'この釘は引き抜きにくい釘だ', 'このくぎはひきぬきにくいくぎだ']
            ]
        }
    ].map(g => Object.assign(g, {
        items: g.items.map(([id, text, kana]) => ({
            id, text, kana, title: text,
            mora: window.MoraCount ? window.MoraCount.count(kana) : 0,
            category: 'sheet', categoryLabel: '滑舌トレーニングシート', subset: 'twister', itaId: null
        }))
    }));

    // 滑舌トレーニングシートの「自己評価チェック」。五十音・滑舌フレーズの結果に出す (2026-12-09 から)。
    // 記録 (selfCheck) と、研究用の CSV (self_voice_forward など) にも残す。並びを変えないこと
    const SELF_CHECK = [
        { key: 'voiceForward', text: '声がしっかり前に出ていた' },
        { key: 'clearEndings', text: '語尾まではっきり言えていた' },
        { key: 'weakSounds', text: '苦手な音がわかった（例：ラ行、サ行 など）' }
    ];

    // ---- 3. 抑揚・共鳴 ----
    // fn(u) (0 <= u <= 1) は、基準の高さ (練習の前に確かめた、いつもの声の高さ) からの半音を返す。
    // kind:
    //   'notes' 「あー」と声を出しながら、鍵盤の音のように、決まった高さへ1音ずつ動かす練習 (台本の抑揚トレーニング①②)。
    //           画面の線が進む速さに合わせて歌い、1音ずつ、高さが合っていたかを見る
    //   'word'  ことばを、ふつうの速さで言う練習。お手本の形を見てから言い、言いはじめから言い終わりまでを
    //           お手本の長さにそろえてくらべる (ことばの中の高さは、なめらかな曲線ではなく、音ごとに段のように変わる)
    //   ('glide' は、以前の「山型」「波型」。2026-12-05 に、台本の練習に置きかえた)
    // labels: グラフの下に出す、ことばの音とその位置。 gaps: 声の出ない子音 (「と」の t など) の位置。くらべるときに数えない
    // 'word' の形は、日本語の合成音声 (macOS の日本語音声) の高さの動きを測って、東京のアクセントに合わせて決めた

    // 'notes' の形を作る。notes: [[音の名前, 基準からの半音, 拍の数, グラフの下に出す字]]。
    // 音と音の間は、表示のために 0.06 秒で切りかえる (判定は、音ごとの区間で見るので、この形は使わない)
    function notesPattern(def) {
        const total = def.notes.reduce((s, n) => s + n[2], 0);
        const durationSec = total * def.secPerBeat;
        let acc = 0;
        const spans = def.notes.map(([name, st, beats, text]) => {
            const u0 = acc / total;
            acc += beats;
            return { name, st, u0, u1: acc / total, text: text || name };
        });
        const ramp = 0.06 / durationSec;
        const fn = (u) => {
            let i = spans.findIndex(s => u < s.u1);
            if (i < 0) i = spans.length - 1;
            const s = spans[i];
            if (i > 0 && u < s.u0 + ramp) {
                const t = (u - s.u0) / ramp;
                return spans[i - 1].st + (s.st - spans[i - 1].st) * (1 - Math.cos(Math.PI * Math.max(0, t))) / 2;
            }
            return s.st;
        };
        return Object.assign({ kind: 'notes', durationSec, spans, fn, labels: spans.map(s => ({ text: s.text, u: (s.u0 + s.u1) / 2 })) }, def);
    }

    // 点 [u, 半音] をつないだ曲線。点と点の間は S 字でつなぎ、点のところでは平らになる
    function keyCurve(points) {
        return (u) => {
            if (u <= points[0][0]) return points[0][1];
            for (let i = 1; i < points.length; i++) {
                const [u1, s1] = points[i];
                if (u <= u1) {
                    const [u0, s0] = points[i - 1];
                    const t = (u - u0) / Math.max(1e-9, u1 - u0);
                    return s0 + (s1 - s0) * (1 - Math.cos(Math.PI * t)) / 2;
                }
            }
            return points[points.length - 1][1];
        };
    }

    // 音の高さ (ド を 0 として、半音)。長調の音階: ド レ ミ ファ ソ / 下の シ ラ ソ
    const DO = 0, RE = 2, MI = 4, FA = 5, SI_L = -1, RA_L = -3, SO_L = -5;
    const INTONATION_PATTERNS = {
        // 台本 第2回・第4回「抑揚トレーニング①」: いまの「あ」の音から、鍵盤のように 3音高く、3音低く
        scale3: notesPattern({
            id: 'scale3',
            vowel: 'あ', // 「あー」で歌う (結果の「母音の響きの地図」で、この母音の色にする)
            label: '音の階段（3音上がって、3音下がる）',
            phrase: 'あー（ド・レ・ミ・ファ → ド・シ・ラ・ソ）',
            desc: '「あー」と声を出しながら、鍵盤のように1音ずつ動かします。いまの声の高さ（ド）から3音上がって（ド・レ・ミ・ファ）もどり、3音下がって（ド・シ・ラ・ソ）もどります。',
            secPerBeat: 1.0,
            notes: [['ド', DO, 1], ['レ', RE, 1], ['ミ', MI, 1], ['ファ', FA, 1], ['ミ', MI, 1], ['レ', RE, 1], ['ド', DO, 1],
                ['シ', SI_L, 1], ['ラ', RA_L, 1], ['ソ', SO_L, 1], ['ラ', RA_L, 1], ['シ', SI_L, 1], ['ド', DO, 1]],
            bandSt: 0.8, tolSt: 0.8
        }),
        // 台本 第2〜4回「抑揚トレーニング②」: 『カエルの歌』を、歌詞の代わりに母音で歌う。
        // 最初のところ (ド レ ミ ファ ミ レ ド) を「あ・え・い・う・え・お・あ」で歌う
        kaeru: notesPattern({
            id: 'kaeru',
            label: 'カエルの歌（母音で歌う）',
            phrase: 'あ・え・い・う・え・お・あー',
            desc: '『カエルの歌』の最初のところ（ド・レ・ミ・ファ・ミ・レ・ド）を、歌詞の代わりに「あ・え・い・う・え・お・あ」で歌います。いまの声の高さを「ド」にします。',
            secPerBeat: 0.8,
            notes: [['ド', DO, 1, 'あ'], ['レ', RE, 1, 'え'], ['ミ', MI, 1, 'い'], ['ファ', FA, 1, 'う'], ['ミ', MI, 1, 'え'], ['レ', RE, 1, 'お'], ['ド', DO, 2, 'あ']],
            bandSt: 0.8, tolSt: 0.8
        }),
        honto: {
            id: 'honto',
            kind: 'word',
            label: '語尾上げ（ほんとう？）',
            phrase: 'ほんとう？',
            desc: 'たずねるときのように、最後の「う」で声を上げます。',
            // ほ (低い) → ん・と (高い) → う (たずねる上がり)。「ほんとう」は平板型のアクセント
            durationSec: 0.8,
            bandSt: 1.8,
            fn: keyCurve([[0, -2], [0.30, 1.0], [0.34, 1.0], [0.56, 0.6], [0.72, 0.4], [0.95, 5.5], [1, 5.6]]),
            labels: [{ text: 'ほ', u: 0.10 }, { text: 'ん', u: 0.26 }, { text: 'と', u: 0.64 }, { text: 'う？', u: 0.88 }],
            gaps: [[0.36, 0.54]],
            // 決め手の動き: 「と」から最後の「う」まで、どれだけ上がったか (中央値どうしの差、半音)
            key: {
                type: 'rise', from: [0.54, 0.74], to: [0.86, 1.0], goodSt: 3, fairSt: 1.5,
                label: '最後の「う」の上がり', researchLabel: '文末の上昇（「う」−「と」）',
                words: { good: 'しっかり上がっています', fair: 'もう少し上げましょう', poor: 'あまり上がっていません' },
                tip: '最後の「う」で、たずねるように声を上げてみましょう。'
            }
        },
        totemo: {
            id: 'totemo',
            kind: 'word',
            label: '強調（「とても」を高く）',
            phrase: 'きょうは「とても」よい天気です',
            desc: '「とても」をいちばん高く言って、ことばを際立たせます。',
            // きょ'うは (高低低) / とても (低高高、強調して高く) / よ'い (高低、少しひかえめ) / て'んき (高低低) です (低く終わる)
            durationSec: 2.0,
            bandSt: 1.8,
            fn: keyCurve([[0, 0.5], [0.05, 2.0], [0.12, -1.0], [0.20, -2.0], [0.31, -1.5], [0.36, -1.5], [0.42, 4.5], [0.50, 4.0],
                [0.59, 1.5], [0.66, -1.5], [0.75, 0.3], [0.83, -2.0], [0.91, -2.8], [1, -4.0]]),
            labels: [{ text: 'きょうは', u: 0.10 }, { text: 'とても', u: 0.43 }, { text: 'よい', u: 0.61 }, { text: 'てんきです', u: 0.87 }],
            gaps: [[0.20, 0.30], [0.36, 0.40], [0.68, 0.73], [0.85, 0.89]],
            // 決め手の動き: 「とても」のいちばん高いところが、ほかのことばのいちばん高いところより、どれだけ高いか (半音)
            key: {
                type: 'peak', target: [0.38, 0.54], others: [[0, 0.2], [0.56, 0.70], [0.72, 0.86]], goodSt: 1.0, fairSt: 0.3,
                label: '「とても」の強調', researchLabel: '「とても」の高さ − ほかのことばの高さ',
                words: { good: 'いちばん高く言えています', fair: 'もう少し高くしましょう', poor: 'ほかのことばより高くなっていません' },
                tip: '「とても」を、ほかのことばより高く言ってみましょう。'
            }
        }
    };
    // 以前の形の名前 (設定に残っているとき、新しい形に読みかえる)。記録 (drill) は以前の名前のまま残る。
    // 「上昇型」「強調型」は、3〜4.5秒かけてなめらかに動かす形だった。
    // 「山型」「波型」は、台本にない練習なので、2026-12-05 に外して、台本の「音の階段」に置きかえた
    const LEGACY_PATTERN_IDS = { rise: 'honto', accent: 'totemo', hill: 'scale3', wave: 'scale3' };

    const EMOTION_PAIRS = {
        bright: {
            id: 'bright',
            label: '平静 vs 明るく',
            step1: '平静（ふつうの気持ちで読む）',
            step2: '明るく・表情をつけて読む',
            short1: '平静',
            short2: '明るく'
        },
        emphasis: {
            id: 'emphasis',
            label: '平静 vs 強調して',
            step1: '平静（ふつうに読む）',
            step2: '大事なことばを高く強調して読む',
            short1: '平静',
            short2: '強調'
        },
        polite: {
            id: 'polite',
            label: '平静 vs ゆっくり丁寧に',
            step1: '平静（ふつうに読む）',
            step2: 'ゆっくり丁寧に抑揚をつけて読む',
            short1: '平静',
            short2: '丁寧'
        }
    };

    const RECOMMENDED_EMOTION_IDS = ['ita_e001', 'ita_e017', 'ita_e022', 'ita_e058', 'ita_e065'];

    // ハミング (台本 第3回「共鳴トレーニング」): 口を閉じて「んー」と声を出し、そのまま「あー」へ移る。
    // 以前の「共鳴チェック」(ふつうの声と、口の奥を広げた声をくらべる) は、台本の「口の開け方」にそろえて、
    // 口の開け方の「開け方くらべ」に移した (2026-12-05)
    const HUMMING = {
        steps: [
            { key: 'hum', prompt: 'ん', text: '口を閉じて「んー」', sec: 3 },
            { key: 'open', prompt: 'あ', text: 'そのまま口を開けて「あー」', sec: 3 }
        ],
        // 判定の目安 (仮の値)。声のとぎれ (秒) と、口のたての開き (%)
        gapGood: 0.25, gapFair: 0.6,
        closedV: 10, openV: 25
    };

    function getEmotionPassages() {
        if (!window.PassagesITA) return [];
        const all = window.PassagesITA.ITA.filter(p => p.subset === 'emotion');
        const recSet = new Set(RECOMMENDED_EMOTION_IDS);
        const rec = RECOMMENDED_EMOTION_IDS.map(id => all.find(p => p.id === id)).filter(Boolean);
        const rest = all.filter(p => !recSet.has(p.id));
        return rec.concat(rest);
    }

    // 滑舌フレーズ (2026-12-06 から): 1つずつではなく、いくつかをまとめて続けて読む (5つほど)。
    //  - ph_sheet_*: 滑舌トレーニングシートの早口ことば (2026-12-09 から。いちばん上に出す)
    //  - ph_twister: 台本 第4回「滑舌トレーニング2」の早口ことば3つ (台本のとおり。シートの「滑舌チャレンジ」の一部)
    //  - ph_youon・ph_giongo1・2: 台本にはない。ITAコーパスの、拗音・外来音・擬音語の文 (文章読みの ②・⑤ の区分と同じ文)
    //  - gojuon: 北原白秋「五十音」(台本にはない。1つで長いので、そのまま)
    // 以前の「青い空」(評価①) は、文章読みの「定番・評価用」で読む
    function makePhraseSet(id, title, items, extra) {
        const P = window.PassagesITA;
        if (P && P.makeSet) return P.makeSet(id, title, items, extra);
        return Object.assign({ id, title, label: title, text: items.map(p => p.text).join('\n'), mora: items.reduce((s, p) => s + (p.mora || 0), 0), items, isSet: true, itaId: null }, extra);
    }
    function getArticPhrases() {
        // group: 'sheet' = 滑舌トレーニングシート・台本のもの、'extra' = そのほか (選ぶ欄で、見出しを分ける)
        const out = SHEET_PHRASE_GROUPS.map(g => makePhraseSet(g.id, `${g.title}（${g.items.length}つ）`, g.items, {
            countWord: 'つ', category: 'sheet', categoryLabel: '滑舌トレーニングシート', subset: 'twister',
            fromSheet: true, group: 'sheet',
            note: `滑舌トレーニングシートの「${g.title}」です。速さを競わず、ゆっくり、ひと音ずつはっきり読みます。`,
            source: '滑舌トレーニングシート（昔から伝わる早口ことばなど）'
        }));
        out.push(makePhraseSet('ph_twister', `台本の早口ことば（${TONGUE_TWISTERS.length}つ）`, TONGUE_TWISTERS, {
            countWord: 'つ', category: 'twister', categoryLabel: '早口ことば', subset: 'twister', fromScript: true, group: 'sheet',
            note: '台本 第4回「滑舌トレーニング2」の早口ことばです。速さを競わず、ゆっくり、ひと音ずつはっきり読みます。',
            source: '昔から伝わる早口ことば'
        }));
        const P = window.PassagesITA;
        const extra = [];
        if (P) {
            const e2 = P.list('e2'), r5 = P.list('r5');
            if (e2.length) extra.push(makePhraseSet('ph_youon', `拗音・外来音（${e2.length}文）`, e2, { category: 'e2', categoryLabel: '拗音・外来音', subset: 'emotion' }));
            P.chunk(r5).forEach((g, i, arr) => extra.push(makePhraseSet(`ph_giongo${i + 1}`, `擬音語・拗音${arr.length > 1 ? ' ' + (i + 1) : ''}（${g.length}文）`, g,
                { category: 'r5', categoryLabel: '擬音語・拗音', subset: 'recitation' })));
            const goj = P.list('classic').find(p => p.id === 'gojuon');
            if (goj) extra.push(goj);
        } else if (window.MoraCount && window.MoraCount.PASSAGES) {
            const goj = window.MoraCount.PASSAGES.find(p => p.id === 'gojuon');
            if (goj) extra.push(goj);
        }
        // 五十音 (北原白秋) の文章は、文章読みと同じものを使うので、group は付けない (付けないものは「そのほか」)
        return out.concat(extra);
    }
    // 以前の設定に残っている滑舌フレーズ (1つずつ選んでいたころの id) を、それが入っているセットに読みかえる
    function articPhraseIdOf(id, phrases) {
        if (phrases.some(p => p.id === id)) return id;
        const set = phrases.find(p => p.items && p.items.some(x => x.id === id));
        return set ? set.id : (phrases[0] ? phrases[0].id : id);
    }

    return {
        BREATH,
        POSTURE_CHECKLIST,
        MOUTH_STRETCH_ORDER,
        MOUTH_STRETCH_HOLD_MS,
        MOUTH_CAL,
        OPEN_COMPARE,
        ARTIC_ROWS,
        SHEET_ROW_IDS,
        ARTIC_PRESETS,
        ARTIC_TEMPOS,
        ROW_GAP_MS,
        ARTIC_REPS,
        TONGUE_TWISTERS,
        SHEET_PHRASE_GROUPS,
        SELF_CHECK,
        INTONATION_PATTERNS,
        LEGACY_PATTERN_IDS,
        keyCurve,
        notesPattern,
        EMOTION_PAIRS,
        RECOMMENDED_EMOTION_IDS,
        HUMMING,
        getEmotionPassages,
        getArticPhrases,
        articPhraseIdOf
    };
})();
