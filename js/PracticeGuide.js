/**
 * PracticeGuide.js
 * ガイド付き練習モード: プロンプト(母音・フレーズ)を順に提示し、発声を促す。
 * TutorialManager (1回きりの全画面オンボーディング) とは異なり、
 * カメラ映像を隠さず繰り返し使う軽量HUD向けのタイマー/ログ管理クラス。
 * Exported as global class for non-module usage
 */
window.PracticeGuide = class PracticeGuide {
    constructor(prompts, options = {}) {
        this.prompts = prompts || [];
        this.holdMs = options.holdMs || 3000;

        this.index = -1;
        this.running = false;
        this.timerId = null;
        this.log = []; // [{prompt, startTime, endTime}] 母音精度スコアの突合に使う

        // イベントフック (ページ側でUI更新に使う)
        this.onPromptChange = null; // (prompt, index, total) => void
        this.onTick = null;         // (remainMs, holdMs) => void
        this.onPromptEnd = null;    // (entry, index) => void  1つの提示が終わった直後 (速報の採点用)
        this.onFinish = null;       // (log) => void
    }

    start() {
        if (!this.prompts.length) return;
        this.stop(false);
        this.running = true;
        this.log = [];
        this.index = -1;
        this._next();
    }

    _next() {
        if (!this.running) return;
        if (this.index >= 0 && this.log[this.index]) {
            this.log[this.index].endTime = Date.now();
            if (this.onPromptEnd) this.onPromptEnd(this.log[this.index], this.index);
        }
        this.index++;
        if (this.index >= this.prompts.length) {
            this.running = false;
            clearInterval(this.timerId);
            if (this.onFinish) this.onFinish(this.log);
            return;
        }
        this.log.push({ prompt: this.prompts[this.index], startTime: Date.now(), endTime: null });
        if (this.onPromptChange) this.onPromptChange(this.prompts[this.index], this.index, this.prompts.length);
        this._countdown(this.holdMs, () => this._next());
    }

    _countdown(ms, cb) {
        const end = Date.now() + ms;
        clearInterval(this.timerId);
        this.timerId = setInterval(() => {
            const remain = end - Date.now();
            if (this.onTick) this.onTick(Math.max(0, remain), ms);
            if (remain <= 0) {
                clearInterval(this.timerId);
                cb();
            }
        }, 100);
    }

    stop(fireFinish = false) {
        const wasRunning = this.running;
        this.running = false;
        clearInterval(this.timerId);
        if (this.index >= 0 && this.log[this.index] && !this.log[this.index].endTime) {
            this.log[this.index].endTime = Date.now();
        }
        if (fireFinish && wasRunning && this.onFinish) this.onFinish(this.log);
    }

    getLog() { return this.log; }
};
