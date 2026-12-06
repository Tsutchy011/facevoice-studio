/**
 * PracticeHistory.js
 * 練習履歴を localStorage に永続化する (複数セッション・複数日をまたいで保持)。
 * SessionTrend がページ滞在中の推移を扱うのに対し、こちらは分析1回=1レコードの長期記録。
 * 保存できない環境 (プライベートブラウジング/容量超過) ではメモリ内のみで動作する。
 * Exported as global class for non-module usage
 */
window.PracticeHistory = class PracticeHistory {
    constructor(options = {}) {
        this.storageKey = options.storageKey || 'fvs_history_v1';
        this.maxRecords = options.maxRecords || 200;
        this.persistent = true;
        this.quotaTrimmed = false;
        this.records = this._load();
    }

    _load() {
        try {
            const raw = localStorage.getItem(this.storageKey);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(r => r && typeof r.t === 'number') : [];
        } catch (e) {
            console.warn('PracticeHistory: 読み込みに失敗しました。', e);
            this.persistent = false;
            return [];
        }
    }

    _save() {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this.records));
            this.persistent = true;
            return;
        } catch (e) {
            if (PracticeHistory.isQuotaError(e) && this._saveTrimmed()) return;
            console.warn('PracticeHistory: 保存に失敗しました。今回のセッション内でのみ保持します。', e);
            this.persistent = false;
        }
    }

    /**
     * 分析1回ぶんを記録する。t (記録時刻) は自動付与。
     * 値が取れなかった項目は null のまま渡してよい (グラフ側でスキップされる)。
     */
    add(record) {
        this.records.push(Object.assign({ t: Date.now() }, record));
        if (this.records.length > this.maxRecords) {
            this.records = this.records.slice(-this.maxRecords);
        }
        this._save();
        return this.records[this.records.length - 1];
    }

    /** 保存できる量の上限を超えたときのエラーか (保存そのものが禁止されているときは false) */
    static isQuotaError(e) {
        return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    }

    /**
     * 容量が足りないとき: 古い記録から、スペクトルの細かいデータ (ltasBins。比較のグラフ用) を外して保存する。
     * 母音ごとのフォルマント (vowelMedians) は、研究用の CSV の列になるので外さない。
     * 保存できたときだけ、外した内容を採用する (保存できないのに、画面の比較用データまで失わないように)。
     */
    _saveTrimmed() {
        const trimmed = this.records.slice();
        for (const field of ['ltasBins']) {
            let removed = 0;
            for (let i = 0; i < trimmed.length - 1; i++) {
                if (trimmed[i] && trimmed[i][field] != null) {
                    trimmed[i] = Object.assign({}, trimmed[i]);
                    delete trimmed[i][field];
                    removed++;
                }
                if (removed && (removed % 10 === 0 || i === trimmed.length - 2)) {
                    try {
                        localStorage.setItem(this.storageKey, JSON.stringify(trimmed));
                        this.records = trimmed;
                        this.quotaTrimmed = true;
                        this.persistent = true;
                        return true;
                    } catch (err) { /* まだ足りないので、続けて外す */ }
                }
            }
        }
        return false;
    }

    getAll() { return this.records; }

    /** 記録に含まれる重複なしの被験者ID一覧 */
    getParticipants() {
        const set = new Set();
        for (const r of this.records) {
            if (r && r.participantId) set.add(String(r.participantId));
        }
        return Array.from(set).sort();
    }

    /**
     * 同じ録音 (takeId) の記録を上書きする。再分析で記録が増えないようにするため。
     * 見つからなければ新規に追加する。
     */
    upsert(takeId, record) {
        const i = takeId ? this.records.findIndex(r => r.takeId === takeId) : -1;
        if (i < 0) return this.add(Object.assign({ takeId }, record));
        this.records[i] = Object.assign({ t: this.records[i].t, takeId }, record);
        this._save();
        return this.records[i];
    }

    /** 指定の練習メニュー (exercise) などで絞り込んだ直近の記録 */
    findLast(predicate) {
        for (let i = this.records.length - 1; i >= 0; i--) if (predicate(this.records[i])) return this.records[i];
        return null;
    }

    /**
     * 指定フィールドが有効な値を持つレコードだけを時刻順で返す。
     * filter を渡すと、そのレコードに絞る (練習メニュー別・計測方式別など)
     */
    getSeries(field, filter = null) {
        return this.records
            .filter(r => typeof r[field] === 'number' && isFinite(r[field]) && (!filter || filter(r)))
            .map(r => ({ t: r.t, v: r[field], r }));
    }

    /**
     * バックアップ (downloadJSON の形式) を読み込んで統合する。
     * 同じ時刻の記録は重複とみなして取り込まない。
     * @returns 追加した件数
     */
    importJSON(obj) {
        const incoming = Array.isArray(obj) ? obj : (obj && Array.isArray(obj.records) ? obj.records : null);
        if (!incoming) throw new Error('練習記録の形式ではありません');
        const seen = new Set(this.records.map(r => r.t));
        const fresh = [];
        for (const r of incoming) {
            if (!r || typeof r !== 'object' || typeof r.t !== 'number' || !isFinite(r.t) || seen.has(r.t)) continue;
            fresh.push(r);
            seen.add(r.t);
        }
        this.records = this.records.concat(fresh).sort((a, b) => a.t - b.t);
        if (this.records.length > this.maxRecords) this.records = this.records.slice(-this.maxRecords);
        this._save();
        // 上限を超えて切り捨てられたものは、追加した件数に数えない
        const kept = new Set(this.records);
        return fresh.filter(r => kept.has(r)).length;
    }

    /** 累計回数・累計練習時間・練習日数・初回日など */
    getSummary() {
        const n = this.records.length;
        if (n === 0) return { count: 0 };
        const totalSec = this.records.reduce((s, r) => s + (typeof r.duration === 'number' && isFinite(r.duration) ? r.duration : 0), 0);
        const days = new Set(this.records.map(r => new Date(r.t).toDateString()));
        const dayMs = 24 * 60 * 60 * 1000;
        const weekAgo = Date.now() - 7 * dayMs;
        return {
            count: n,
            totalSec,
            dayCount: days.size,
            firstAt: this.records[0].t,
            lastAt: this.records[n - 1].t,
            last7dCount: this.records.filter(r => r.t >= weekAgo).length
        };
    }

    clear() {
        this.records = [];
        try {
            localStorage.removeItem(this.storageKey);
        } catch (e) {
            console.warn('PracticeHistory: 削除に失敗しました。', e);
        }
    }

    /** バックアップ用の JSON ダウンロード */
    downloadJSON(filename = 'facevoice_history.json') {
        const blob = new Blob([JSON.stringify({ records: this.records, exportedAt: Date.now() }, null, 2)],
            { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        // すぐに破棄すると、Safari では保存に失敗することがある
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
};
