/**
 * SessionTrend
 * 「絶対値の良し悪し」ではなく「セッション内での相対的な変化」を見せるための
 * 共有トレンド集計ユーティリティ。まむし指検知(HandFormAnalyzer)と
 * 姿勢チェック(PostureAnalyzer)の両方から使う。
 *
 * 0..1 などのスカラー値を時系列で受け取り、一定時間(bucketMs)ごとの平均値に
 * 集計する。getSummary() でセッション最初の windowMs と直近の windowMs を
 * 比較し、変化の方向(増加/減少/横ばい)を返す。
 */
window.SessionTrend = class SessionTrend {
    constructor({ bucketMs = 30000, windowMs = 60000, maxBuckets = 120, flatPct = 5 } = {}) {
        this.bucketMs = bucketMs;
        this.windowMs = windowMs;
        this.maxBuckets = maxBuckets;
        this.flatPct = flatPct; // これ未満の変化率は「横ばい」扱い
        this.buckets = []; // [{t, sum, n}] t = バケツ開始時刻
    }

    push(value, t) {
        if (value == null || Number.isNaN(value)) return;
        let b = this.buckets.length ? this.buckets[this.buckets.length - 1] : null;
        if (!b || t - b.t >= this.bucketMs) {
            b = { t, sum: 0, n: 0 };
            this.buckets.push(b);
            while (this.buckets.length > this.maxBuckets) this.buckets.shift();
        }
        b.sum += value;
        b.n += 1;
    }

    /** [{t, avg, n}] セッション開始からの全バケツ */
    getBuckets() {
        return this.buckets.map(b => ({ t: b.t, avg: b.sum / b.n, n: b.n }));
    }

    /**
     * セッション最初の windowMs と直近の windowMs の平均を比較する。
     * @returns { ready, early, recent, deltaPct, direction }
     */
    getSummary() {
        if (this.buckets.length === 0) {
            return { ready: false, early: null, recent: null, deltaPct: null, direction: 'flat' };
        }
        const first = this.buckets[0].t;
        const last = this.buckets[this.buckets.length - 1].t;
        const span = last - first;
        if (span < this.windowMs) {
            return { ready: false, early: null, recent: null, deltaPct: null, direction: 'flat' };
        }

        const avgOf = (predicate) => {
            let sum = 0, n = 0;
            for (const b of this.buckets) {
                if (!predicate(b.t)) continue;
                sum += b.sum; n += b.n;
            }
            return n > 0 ? sum / n : null;
        };

        const early = avgOf(t => t < first + this.windowMs);
        const recent = avgOf(t => t >= last - this.windowMs);
        if (early == null || recent == null) {
            return { ready: false, early, recent, deltaPct: null, direction: 'flat' };
        }

        const eps = 1e-6;
        const deltaPct = ((recent - early) / Math.max(Math.abs(early), eps)) * 100;
        let direction = 'flat';
        if (Math.abs(deltaPct) >= this.flatPct) direction = deltaPct > 0 ? 'up' : 'down';

        return { ready: true, early, recent, deltaPct, direction };
    }

    reset() {
        this.buckets = [];
    }
};
