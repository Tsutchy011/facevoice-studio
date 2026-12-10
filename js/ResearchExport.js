/**
 * ResearchExport.js
 * 指導者・研究モード向けの CSV 出力（サマリーCSV / フレーム時系列CSV）および WAV ファイル名整形。
 * BOM付き UTF-8 出力により、Excel / R / Python / SPSS で文字化けなく開ける。
 * Exported as global object for non-module usage
 */
window.ResearchExport = (function () {
    'use strict';

    function csvEscape(val) {
        if (val === null || val === undefined) return '';
        if (typeof val === 'number') {
            if (!isFinite(val)) return '';
            return String(val);
        }
        if (typeof val === 'boolean') return val ? '1' : '0';
        const s = String(val);
        if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
    }

    const round = (v, dec = 3) => (typeof v === 'number' && isFinite(v) ? Number(v.toFixed(dec)) : '');

    const SUMMARY_COLUMNS = [
        'record_id', 'timestamp_iso', 'participant_id', 'session_no', 'phase',
        'exercise', 'sub_mode', 'passage_id', 'ita_id',
        'quality_level', 'snr_db', 'speech_db', 'clip_ratio',
        'duration_sec', 'speech_sec', 'pause_sec', 'pause_count', 'speech_ratio_pct',
        'mora_count', 'mora_per_min', 'artic_rate', 'mora_exact',
        'f0_median_hz', 'f0_mean_hz', 'f0_sd_hz', 'f0_sd_st', 'f0_p10_hz', 'f0_p90_hz', 'f0_range_st', 'voiced_ratio',
        'rms_mean_db', 'rms_sd_db', 'rms_range_db', 'mod_depth', 'tail_delta_db',
        'centroid_hz', 'alpha_ratio_db', 'singers_band_db', 'high_band_4_8k_db',
        'hnr_db', 'yin_conf_mean',
        'vowel_score', 'vowel_space_pct', 'tvsa_hz2', 'pvsa_hz2', 'tvsa_bark2', 'pvsa_bark2', 'vai', 'fcr', 'voice_scale_k',
        'a_f1', 'a_f2', 'a_f3', 'i_f1', 'i_f2', 'i_f3', 'u_f1', 'u_f2', 'u_f3', 'e_f1', 'e_f2', 'e_f3', 'o_f1', 'o_f2', 'o_f3',
        'mouth_v_avg', 'mouth_v_range', 'mouth_h_avg', 'mouth_h_range',
        'mouth_j_avg', 'mouth_j_range', 'mouth_r_avg', 'mouth_r_range',
        // mouth_asym (口角の左右差、独自の目安) は 2026-12-06 にやめた。列は残し、それより前の記録だけに値がある
        'mouth_asym', 'head_roll_sd', 'memo',
        'drill_detail', // 練習の中身 (カーブの形・読み比べの種類・母音・五十音の行とテンポ・まとめて読んだ文の番号など)
        'trace_in_band_pct', 'mouth_zone_pct',
        'pair_id', // 2回続けて録る練習の組 (1回目の record_id)
        // 抑揚なぞりのことばの形 (drill_detail が honto / totemo)。言いはじめから言い終わりまでを、お手本の長さにそろえてくらべる。
        // shape_r: お手本との相関係数。key_st: 決め手の動き (honto は「う」−「と」の上昇、totemo は「とても」− ほかのことばの高さ。半音)
        'trace_shape_r', 'trace_key_st',
        // ここから 2026-12-05 (台本に合わせて足した練習)。
        // 音の階段・カエルの歌 (drill_detail が scale3 / kaeru): 高さが合っていた音の割合 (%) と、ずれの平均 (半音。全体のずれを除いた絶対値)
        'trace_note_hit_pct', 'trace_note_err_st',
        // ハミング (sub_mode が humming): 「んー」から「あー」までの声のとぎれの最長 (秒)、「んー」「あー」の口のたての開き (%)
        'hum_gap_sec', 'hum_closed_v', 'hum_open_v',
        // 呼吸 (exercise が breath): 息を吐いた時間 (秒)。本人がボタンで知らせた時間 (自己申告)
        'breath_set1_sec', 'breath_set2_sec', 'breath_set3_sec',
        // ここから 2026-12-06。口の横の広がりを、その人のいつもの口 (力を抜いて閉じた口) を 0 とした値の平均 (−50〜+50。
        // 1 は mouth_h_avg の目盛りの 1% と同じ大きさ) と、そのときのいつもの口を mouth_h_avg の目盛りで表した値 (%)
        'mouth_h_rel_avg', 'mouth_h_base',
        // ここから 2026-12-06 (2つめ)。口の測り方「一人ひとりに合わせる」で練習したときの値。mouth_measure: person (一人ひとり) / std (標準)。
        // *_cal_avg・mouth_range_cal・hum_*_cal は、はじめにはかったその人の口の動ける範囲を 100 とした割合
        // (たて・あご・丸めは 0〜100。横は、いつもの口を 0、いちばん横に引いた口を +100、いちばんすぼめた口を −100)。
        // mouth_range_cal: 口の動きの大きさ (たて・あごの 10〜90 パーセンタイルの幅と、横の幅の半分のうち、いちばん大きいもの)。
        // hum_closed_cal / hum_open_cal: ハミングの「んー」「あー」の口のたての開き。
        // mouth_cal_*: そのときに使った範囲 (はかった日時と、閉じた口・いちばん大きく動かしたときの値。v・j・r は mouth_v_avg などと同じ目盛り、
        // h は mouth_h_avg と同じ目盛りで、0 未満・100 超えもある。h_max は横に引いた口、h_min はすぼめた口)
        'mouth_measure', 'mouth_v_cal_avg', 'mouth_h_cal_avg', 'mouth_j_cal_avg', 'mouth_r_cal_avg', 'mouth_range_cal',
        'hum_closed_cal', 'hum_open_cal',
        'mouth_cal_time', 'mouth_cal_v_rest', 'mouth_cal_v_max', 'mouth_cal_j_rest', 'mouth_cal_j_max',
        'mouth_cal_r_rest', 'mouth_cal_r_max', 'mouth_cal_h_rest', 'mouth_cal_h_max', 'mouth_cal_h_min',
        // 顔が横を向いていて (向きが 15° をこえて)、口の計算から外したフレームの割合 (%)
        'face_turned_pct',
        // 2026-12-06 (3つめ) から: マイクの感度 (high = 高め / normal = ふつう)。声の高さを探す境目がちがうので、
        // f0_* や voiced_ratio などを、感度のちがう記録どうしでくらべるときは注意する。録音しない練習と、それより前の記録は空
        'mic_sensitivity',
        // 2026-12-06 (6つめ) から: まとめて読む練習を1文ずつ送って読んだとき、mora_per_min (間を含む話す速さ) で、
        // 文と文の間をこの秒数までとして数えた (ボタンで送る時間を数えないため)。空 = 間をそのまま数えた
        'pause_cap_sec',
        // 2026-12-09 から: 滑舌トレーニングシートの「自己評価チェック」(五十音・滑舌フレーズの結果で、本人が付けるしるし)。
        // 1 = しるしあり、0 = なし。空 = しるしを1つも付けたり外したりしなかった (答えていない) か、ほかの練習
        //  self_voice_forward: 声がしっかり前に出ていた / self_clear_endings: 語尾まではっきり言えていた /
        //  self_weak_sounds: 苦手な音がわかった（例：ラ行、サ行 など）
        'self_voice_forward', 'self_clear_endings', 'self_weak_sounds',
        // 2026-12-10 から: 母音ごとの F1・F2 を出した分析の上限周波数 (Hz)。ふだんは 6000 (48 kHz で録音) か 5512.5 (44.1 kHz)。
        // 母音の練習で F1・F2 がゆれていた母音は、上限を下げて選び直す (48 kHz では 4800 か 4000、44.1 kHz では 4410 か 3675)。
        // 母音の練習と開け方くらべの記録だけ。それより前の記録は空
        'a_fm_ceiling_hz', 'i_fm_ceiling_hz', 'u_fm_ceiling_hz', 'e_fm_ceiling_hz', 'o_fm_ceiling_hz'
    ];

    const selfCheckCell = (r, i) => (Array.isArray(r.selfCheck) && i < r.selfCheck.length ? (r.selfCheck[i] ? 1 : 0) : '');

    function recordToRow(r) {
        const vm = r.vowelMedians || {};
        const vf = (v, f) => (vm[v] && typeof vm[v][f] === 'number' && isFinite(vm[v][f]) ? Math.round(vm[v][f] * 10) / 10 : '');
        const mc = r.mouthCalRef || {}; // 口の測り方「一人ひとりに合わせる」で使った範囲
        const map = {
            record_id: r.takeId || r.t || '',
            timestamp_iso: r.t ? new Date(r.t).toISOString() : '',
            participant_id: r.participantId || '',
            session_no: r.sessionNo != null ? r.sessionNo : '',
            phase: r.phase || '',
            exercise: r.exercise || '',
            sub_mode: r.subMode || '',
            passage_id: r.passageId || '',
            ita_id: r.itaId || '',
            quality_level: r.quality || '',
            snr_db: round(r.snrDb, 2),
            speech_db: round(r.speechDb, 2),
            clip_ratio: round(r.clipRatio, 6),
            duration_sec: round(r.duration, 2),
            speech_sec: round(r.speechSec, 2),
            pause_sec: round(r.pauseSec, 2),
            pause_count: r.pauseCount != null ? r.pauseCount : '',
            speech_ratio_pct: round(r.speechRatio, 1),
            mora_count: r.moraCount != null ? r.moraCount : '',
            mora_per_min: round(r.moraPerMin, 1),
            artic_rate: round(r.articRate, 1),
            mora_exact: r.moraExact === null || r.moraExact === undefined ? '' : (r.moraExact ? 1 : 0),
            f0_median_hz: round(r.medianHz, 2),
            f0_mean_hz: round(r.meanHz, 2),
            f0_sd_hz: round(r.f0SdHz, 2),
            f0_sd_st: round(r.f0SdSt, 3),
            f0_p10_hz: round(r.f0P10Hz, 2),
            f0_p90_hz: round(r.f0P90Hz, 2),
            f0_range_st: round(r.semitoneRange, 3),
            voiced_ratio: round(r.voicedRatio, 3),
            rms_mean_db: round(r.rmsMeanDb, 2),
            rms_sd_db: round(r.rmsSdDb, 2),
            rms_range_db: round(r.rmsRangeDb, 2),
            mod_depth: round(r.modDepthDb, 2),
            tail_delta_db: round(r.tailDeltaDb, 2),
            centroid_hz: round(r.centroid, 1),
            alpha_ratio_db: round(r.alphaRatioDb, 2),
            singers_band_db: round(r.singersBandDb, 2),
            high_band_4_8k_db: round(r.highBand4to8kDb, 2),
            hnr_db: round(r.hnrDb, 2),
            yin_conf_mean: round(r.yinConfMean, 3),
            vowel_score: round(r.vowelScore, 1),
            vowel_space_pct: round(r.vowelSpacePct, 1),
            tvsa_hz2: round(r.tVSA, 1),
            pvsa_hz2: round(r.pVSA, 1),
            tvsa_bark2: round(r.tVSABark, 3),
            pvsa_bark2: round(r.pVSABark, 3),
            vai: round(r.vai, 4),
            fcr: round(r.fcr, 4),
            voice_scale_k: round(r.voiceScale, 3),
            a_f1: vf('あ', 'F1'), a_f2: vf('あ', 'F2'), a_f3: vf('あ', 'F3'),
            i_f1: vf('い', 'F1'), i_f2: vf('い', 'F2'), i_f3: vf('い', 'F3'),
            u_f1: vf('う', 'F1'), u_f2: vf('う', 'F2'), u_f3: vf('う', 'F3'),
            e_f1: vf('え', 'F1'), e_f2: vf('え', 'F2'), e_f3: vf('え', 'F3'),
            o_f1: vf('お', 'F1'), o_f2: vf('お', 'F2'), o_f3: vf('お', 'F3'),
            mouth_v_avg: round(r.avgV, 1), mouth_v_range: round(r.rangeV, 1),
            mouth_h_avg: round(r.avgH, 1), mouth_h_range: round(r.rangeH, 1),
            mouth_j_avg: round(r.avgJ, 1), mouth_j_range: round(r.rangeJ, 1),
            mouth_r_avg: round(r.avgR, 1), mouth_r_range: round(r.rangeR, 1),
            mouth_asym: round(r.mouthAsym, 2),
            head_roll_sd: round(r.headRollSd, 2),
            memo: r.memo || '',
            drill_detail: r.drill || '',
            trace_in_band_pct: round(r.inBandPct, 1),
            mouth_zone_pct: round(r.mouthZonePct, 1),
            pair_id: r.pairId || '',
            trace_shape_r: round(r.traceShapeR, 3),
            trace_key_st: round(r.traceKeySt, 2),
            trace_note_hit_pct: round(r.noteHitPct, 1),
            trace_note_err_st: round(r.noteErrSt, 2),
            hum_gap_sec: round(r.humGapSec, 2),
            hum_closed_v: round(r.humClosedV, 1),
            hum_open_v: round(r.humOpenV, 1),
            breath_set1_sec: round(r.breathSets && r.breathSets[0], 1),
            breath_set2_sec: round(r.breathSets && r.breathSets[1], 1),
            breath_set3_sec: round(r.breathSets && r.breathSets[2], 1),
            mouth_h_rel_avg: round(r.avgHRel, 1),
            mouth_h_base: round(r.hBase, 1),
            mouth_measure: r.mouthMeasure || '',
            mouth_v_cal_avg: round(r.avgVc, 1),
            mouth_h_cal_avg: round(r.avgHc, 1),
            mouth_j_cal_avg: round(r.avgJc, 1),
            mouth_r_cal_avg: round(r.avgRc, 1),
            mouth_range_cal: round(r.rangeC, 1),
            hum_closed_cal: round(r.humClosedC, 1),
            hum_open_cal: round(r.humOpenC, 1),
            mouth_cal_time: r.mouthCalT ? new Date(r.mouthCalT).toISOString() : '',
            mouth_cal_v_rest: round(mc.vRest, 1), mouth_cal_v_max: round(mc.vMax, 1),
            mouth_cal_j_rest: round(mc.jRest, 1), mouth_cal_j_max: round(mc.jMax, 1),
            mouth_cal_r_rest: round(mc.rRest, 1), mouth_cal_r_max: round(mc.rMax, 1),
            mouth_cal_h_rest: round(mc.hRest, 1), mouth_cal_h_max: round(mc.hMax, 1), mouth_cal_h_min: round(mc.hMin, 1),
            face_turned_pct: round(r.faceTurnedPct, 1),
            mic_sensitivity: r.micSense || '',
            pause_cap_sec: round(r.pauseCapSec, 2),
            self_voice_forward: selfCheckCell(r, 0),
            self_clear_endings: selfCheckCell(r, 1),
            self_weak_sounds: selfCheckCell(r, 2),
            a_fm_ceiling_hz: vf('あ', 'ceilHz'), i_fm_ceiling_hz: vf('い', 'ceilHz'), u_fm_ceiling_hz: vf('う', 'ceilHz'),
            e_fm_ceiling_hz: vf('え', 'ceilHz'), o_fm_ceiling_hz: vf('お', 'ceilHz')
        };
        return SUMMARY_COLUMNS.map(col => csvEscape(map[col])).join(',');
    }

    function buildSummaryCsv(records) {
        const lines = [SUMMARY_COLUMNS.join(',')];
        for (const r of (records || [])) lines.push(recordToRow(r));
        return '\uFEFF' + lines.join('\r\n') + '\r\n';
    }

    const FRAME_COLUMNS = [
        'time_sec', 'in_speech', 'rms_db', 'f0_hz', 'f0_conf',
        'f1_hz', 'f2_hz', 'f3_hz', 'b1_hz', 'b2_hz',
        // mouth_asym は 2026-12-06 にやめた (列は残し、空にする)
        'mouth_v', 'mouth_h', 'mouth_j', 'mouth_r', 'mouth_asym', 'head_roll_deg', 'prompt',
        // 2026-12-06 から: 横の広がり (いつもの口を 0)。口の測り方「一人ひとりに合わせる」で練習したときの値 (その人の範囲を 100。横は −100〜+100)
        'mouth_h_rel', 'mouth_v_cal', 'mouth_h_cal', 'mouth_j_cal', 'mouth_r_cal',
        // 顔の左右の向き (度。カメラの画像で鼻の先が右にずれる向きが正) と、横を向いていて口の計算から外したか (1 / 0)
        'head_yaw_deg', 'face_turned'
    ];

    /** 時系列配列から時間 tSec に最も近い要素 (maxDiff 秒以内) を二分探索で探す */
    function nearestByTime(arr, getT, tSec, maxDiff) {
        if (!arr || !arr.length) return null;
        let lo = 0, hi = arr.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (getT(arr[mid]) < tSec) lo = mid + 1; else hi = mid;
        }
        let best = arr[lo], bestD = Math.abs(getT(best) - tSec);
        if (lo > 0) {
            const prev = arr[lo - 1], d = Math.abs(getT(prev) - tSec);
            if (d < bestD) { best = prev; bestD = d; }
        }
        return bestD <= maxDiff ? best : null;
    }

    function buildFrameCsv(take) {
        if (!take) return '\uFEFF' + FRAME_COLUMNS.join(',') + '\r\n';
        const an = take.analysis || {};
        const res = an.result || {};
        const sp = res.speech && res.speech.ready ? res.speech : null;
        const dur = take.duration || res.duration || 0;
        const pitch = res.pitch || [];
        const formants = res.formants || [];
        const face = (take.formFrames || []).map(f => ({
            t: (f.time - (take.startWall || 0)) / 1000,
            v: f.v, h: f.h, j: f.j, r: f.r, asym: f.asym, rollDeg: f.rollDeg,
            hr: f.hr, cv: f.cv, chr: f.chr, cj: f.cj, cr: f.cr, yaw: f.yaw, turned: f.turned
        })).filter(f => f.t >= -0.2);
        const log = (take.practiceLog || []).map(e => ({
            prompt: e.prompt,
            a: (e.startTime - (take.startWall || 0)) / 1000,
            b: ((e.endTime || e.startTime) - (take.startWall || 0)) / 1000
        }));

        const lines = [FRAME_COLUMNS.join(',')];
        const PITCH_HALF = 256 / 12000; // ピッチの時刻はフレームの始まりなので、中心にそろえる (フォルマントは中心)
        const step = 0.02;
        const nSteps = Math.max(1, Math.floor(dur / step));
        for (let i = 0; i <= nSteps; i++) {
            const t = Math.round(i * step * 100) / 100;
            let inSpeech = '';
            let rmsDb = '';
            if (sp) {
                const inside = sp.segments.some(s => t >= s.start && t <= s.end);
                inSpeech = inside ? 1 : 0;
                const ei = Math.round((t * 1000) / (sp.frameMs || 10));
                if (sp.env && ei >= 0 && ei < sp.env.length) rmsDb = round(sp.env[ei], 2);
            }
            const p = nearestByTime(pitch, x => x.t + PITCH_HALF, t, 0.025);
            const fm = nearestByTime(formants, x => x.t, t, 0.025);
            const fc = nearestByTime(face, x => x.t, t, 0.06);
            const pr = log.find(e => t >= e.a && t <= e.b);

            const row = [
                t.toFixed(2),
                inSpeech,
                rmsDb,
                p && p.hz > 0 ? round(p.hz, 2) : '',
                p && p.hz > 0 ? round(p.confidence, 3) : '',
                fm && fm.F1 > 0 ? round(fm.F1, 1) : '',
                fm && fm.F2 > 0 ? round(fm.F2, 1) : '',
                fm && fm.F3 > 0 ? round(fm.F3, 1) : '',
                fm && fm.B1 > 0 ? round(fm.B1, 1) : '',
                fm && fm.B2 > 0 ? round(fm.B2, 1) : '',
                fc ? round(fc.v, 1) : '',
                fc ? round(fc.h, 1) : '',
                fc ? round(fc.j, 1) : '',
                fc ? round(fc.r, 1) : '',
                fc && fc.asym != null ? round(fc.asym, 2) : '',
                fc && fc.rollDeg != null ? round(fc.rollDeg, 2) : '',
                pr ? pr.prompt : '',
                fc && fc.hr != null ? round(fc.hr, 1) : '',
                fc && fc.cv != null ? round(fc.cv, 1) : '',
                fc && fc.chr != null ? round(fc.chr, 1) : '',
                fc && fc.cj != null ? round(fc.cj, 1) : '',
                fc && fc.cr != null ? round(fc.cr, 1) : '',
                fc && fc.yaw != null ? round(fc.yaw, 1) : '',
                fc && fc.turned != null ? (fc.turned ? 1 : 0) : ''
            ].map(csvEscape).join(',');
            lines.push(row);
        }
        return '\uFEFF' + lines.join('\r\n') + '\r\n';
    }

    function sanitizePart(s) {
        return String(s || '').trim().replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
    }

    function researchWavName(take, meta = {}) {
        const d = new Date((take && take.recordedAt) || Date.now());
        const p2 = (n) => String(n).padStart(2, '0');
        const ts = `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
        const parts = ['fvs'];
        const pid = sanitizePart(meta.participantId);
        if (pid) parts.push(pid);
        if (meta.sessionNo != null && meta.sessionNo !== '') parts.push('S' + p2(Number(meta.sessionNo) || 0));
        const ph = sanitizePart(meta.phase);
        if (ph) parts.push(ph);
        if (take && take.mode) parts.push(sanitizePart(take.mode));
        // 練習の中身 (2回続けて録る練習は、回の番号も)
        const sub = take && take.subMode ? take.subMode + (take.pairStep ? '_' + take.pairStep : '') : '';
        if (sub) parts.push(sanitizePart(sub));
        if (take && take.passage) {
            const pId = sanitizePart(take.passage.itaId || take.passage.id);
            if (pId) parts.push(pId);
        }
        parts.push(ts);
        // 最後に記録の ID (サマリーCSV の record_id と同じ) を付けて、CSV の行と対応がとれるようにする
        if (take && take.id) parts.push(sanitizePart(take.id));
        return parts.join('_') + '.wav';
    }

    function downloadCsv(csvText, filename) {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    return {
        SUMMARY_COLUMNS,
        FRAME_COLUMNS,
        csvEscape,
        buildSummaryCsv,
        buildFrameCsv,
        researchWavName,
        downloadCsv
    };
})();
