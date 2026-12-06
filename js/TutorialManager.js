/**
 * TutorialManager.js
 * Manages step-by-step onboarding guide with popups/overlays.
 *  - 案内している場所を、明るい枠で囲んで示す (まわりは暗くする)
 *  - 画面をスクロール・リサイズしたら、枠と吹き出しの位置を合わせ直す
 *  - Esc キーで終了できる
 */
window.TutorialManager = class TutorialManager {
    constructor(steps, options = {}) {
        this.steps = steps || [];
        // 表示済みフラグの保存先。ページごとに分けたい場合は options.storageKey を渡す
        this.storageKey = options.storageKey || 'tutorial_completed';
        this.currentStep = 0;
        this.overlay = null;
        this.popup = null;
        this.spot = null;
        this._target = null;
        this._active = false;
        this._timer = null;
        this._onReflow = () => { if (this._active) this._place(); };
        this._onKey = (e) => { if (this._active && e.key === 'Escape') this.end(); };
        this._initUI();
    }

    _initUI() {
        // Create Overlay (背景の操作を止める)
        this.overlay = document.createElement('div');
        this.overlay.className = 'tutorial-overlay';
        Object.assign(this.overlay.style, {
            position: 'fixed',
            top: 0, left: 0, width: '100%', height: '100%',
            background: 'rgba(0,0,0,0.5)',
            zIndex: 9998,
            display: 'none',
            // pointerEvents: 'none' // REMOVE THIS: We WANT to block clicks on background
        });
        document.body.appendChild(this.overlay);

        // 案内している場所を囲む枠。枠の外側を大きな影で暗くする
        this.spot = document.createElement('div');
        this.spot.className = 'tutorial-spot';
        Object.assign(this.spot.style, {
            position: 'fixed',
            display: 'none',
            pointerEvents: 'none',
            zIndex: 9998,
            borderRadius: '12px',
            boxShadow: '0 0 0 3px var(--accent, #4da3ff), 0 0 0 9999px rgba(0,0,0,0.55)'
        });
        document.body.appendChild(this.spot);

        // Create Popup Bubble
        this.popup = document.createElement('div');
        this.popup.className = 'tutorial-popup';
        this.popup.setAttribute('role', 'dialog');
        this.popup.setAttribute('aria-live', 'polite');
        Object.assign(this.popup.style, {
            position: 'fixed',
            background: 'var(--surface, white)',
            color: 'var(--text, #333)',
            border: '1px solid var(--border, transparent)',
            padding: '20px',
            borderRadius: '8px',
            boxShadow: '0 4px 15px rgba(0,0,0,0.3)',
            zIndex: 9999,
            // 画面の中央に置く方式では、幅が画面の半分に縮むことがあるため、幅を明示する
            width: 'min(300px, calc(100vw - 32px))',
            boxSizing: 'border-box',
            maxWidth: '300px',
            display: 'none',
            textAlign: 'center'
        });
        document.body.appendChild(this.popup);
    }

    start() {
        if (!this.steps || this.steps.length === 0) {
            console.warn("TutorialManager: No steps defined.");
            return;
        }
        console.log("TutorialManager: Starting tutorial.");
        this.currentStep = 0;
        if (!this._active) {
            this._active = true;
            window.addEventListener('resize', this._onReflow);
            window.addEventListener('scroll', this._onReflow, true);
            document.addEventListener('keydown', this._onKey);
        }
        this.showStep(0);
    }

    showStep(index) {
        if (index >= this.steps.length) {
            this.end();
            return;
        }

        const step = this.steps[index];
        let target = step.targetId ? document.querySelector(step.targetId) : null;
        // 画面に出ていない要素 (別のタブの中など) は、場所を示さずに中央に出す
        if (target && target.getClientRects().length === 0) target = null;
        this._target = target;

        // Show Overlay
        this.overlay.style.display = 'block';

        // Content
        this.popup.innerHTML = `
            <h3 style="margin-top:0; font-size:1.1rem; color:var(--text, #333);">${step.title}</h3>
            <p style="font-size:0.95rem; color:var(--text-2, #666); line-height:1.5;">${step.text}</p>
            <div style="display:flex; justify-content:center; gap:10px; margin-top:15px;">
                <button id="tut-skip-btn" type="button" style="
                    background: transparent; color: var(--text-2, #777); border: 1px solid var(--border, #ddd);
                    padding: 8px 14px; min-height: 44px; border-radius: 6px; cursor: pointer; font-size:0.9rem;">
                    ${index === this.steps.length - 1 ? '閉じる' : 'スキップ'}
                </button>
                <button id="tut-next-btn" type="button" style="
                    background: var(--btn-primary-bg, var(--accent, #007bff)); color: var(--on-accent, white); border: none;
                    padding: 8px 18px; min-height: 44px; border-radius: 6px; cursor: pointer; font-size:0.95rem; font-weight:bold;">
                    ${index === this.steps.length - 1 ? '完了' : `次へ（${index + 1}/${this.steps.length}）`}
                </button>
            </div>
        `;
        this.popup.style.display = 'block';

        // Positioning
        clearTimeout(this._timer);
        if (target) {
            // Add scroll to view, then place after the scroll settles
            try { target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" }); } catch (e) { /* noop */ }
            this._place();
            this._timer = setTimeout(() => this._place(), 300);
        } else {
            this._place();
        }

        // Bind Buttons (Re-bind every time innerHTML changes)
        const nextBtn = document.getElementById('tut-next-btn');
        const skipBtn = document.getElementById('tut-skip-btn');

        if (nextBtn) {
            nextBtn.onclick = (e) => {
                e.stopPropagation(); // Prevent bubbling
                this.showStep(index + 1);
            };
            try { nextBtn.focus({ preventScroll: true }); } catch (e) { /* noop */ }
        }

        if (skipBtn) skipBtn.onclick = (e) => {
            e.stopPropagation();
            this.end();
        };

        this.currentStep = index;
    }

    // 枠と吹き出しを、案内している要素の位置に合わせる
    _place() {
        const target = this._target;
        if (!target || target.getClientRects().length === 0) {
            // Center if no target
            this.spot.style.display = 'none';
            this.overlay.style.background = 'rgba(0,0,0,0.5)';
            this.popup.style.top = '50%';
            this.popup.style.left = '50%';
            this.popup.style.transform = 'translate(-50%, -50%)';
            return;
        }
        const rect = target.getBoundingClientRect();
        const pad = 6;
        Object.assign(this.spot.style, {
            display: 'block',
            left: (rect.left - pad) + 'px',
            top: (rect.top - pad) + 'px',
            width: (rect.width + pad * 2) + 'px',
            height: (rect.height + pad * 2) + 'px'
        });
        this.overlay.style.background = 'transparent'; // 暗くするのは枠の影に任せる

        const popupH = this.popup.offsetHeight || 160;
        // 画面下部の要素 (固定ドック等) では上側に表示する
        let top = rect.bottom + 15;
        if (top + popupH > window.innerHeight - 10) {
            top = Math.max(10, rect.top - popupH - 15);
        }
        this.popup.style.top = top + 'px';
        // Center horizontally relative to target, clamp to screen
        const popupW = this.popup.offsetWidth || 300;
        let left = rect.left + (rect.width / 2) - popupW / 2;
        if (left + popupW > window.innerWidth - 10) left = window.innerWidth - popupW - 10;
        if (left < 10) left = 10;
        this.popup.style.left = left + 'px';
        this.popup.style.transform = 'none';
    }

    end() {
        clearTimeout(this._timer);
        this.overlay.style.display = 'none';
        this.popup.style.display = 'none';
        this.spot.style.display = 'none';
        this._target = null;
        if (this._active) {
            this._active = false;
            window.removeEventListener('resize', this._onReflow);
            window.removeEventListener('scroll', this._onReflow, true);
            document.removeEventListener('keydown', this._onKey);
        }
        try { localStorage.setItem(this.storageKey, 'true'); } catch (e) { /* 保存できない環境 */ }
        console.log("TutorialManager: Finished.");
    }
}
