/**
 * CameraManager
 * Handles camera access and frame processing loop.
 *  - 起動の途中で stop() されたら、その起動を取りやめる (あとから届いたカメラは、届いた時点で止める)
 *  - 起動の途中でもう一度 start() されたら、同じ起動を待つ (カメラを二重に開かない)
 * Exported as global class for non-module usage
 */
window.CameraManager = class CameraManager {
    constructor(videoElement, config = {}) {
        this.videoElement = videoElement;
        this.canvasElement = config.canvasElement;
        this.onFrame = config.onFrame || (() => { });
        this.width = config.width || 1920;
        this.height = config.height || 1080;
        this.facingMode = config.facingMode || 'user';

        this.stream = null;
        this.isPlaying = false;
        this.animationId = null;

        this._startId = 0;      // 起動1回ごとの番号。stop() で進めて、途中の起動を無効にする
        this._starting = null;  // 起動の途中なら、その Promise
        this._abortWait = null; // 映像が届くのを待っている間だけ入る (待つのをやめる関数)
        this._loopId = 0;       // フレーム処理の繰り返しの番号
    }

    /**
     * カメラを起動する。
     * options.metadataTimeoutMs: カメラは開けたのに映像が届かないとき、待つのを打ち切るまでの時間 (ms)。
     *   許可をたずねる表示に答えるまでの時間は数えない。時間切れは name が 'TimeoutError' のエラーになる
     */
    async start(options = {}) {
        if (this.isPlaying) return;
        if (!this._starting) {
            const run = this._open(++this._startId, options);
            this._starting = run;
            const clear = () => { if (this._starting === run) this._starting = null; };
            run.then(clear, clear);
        }
        return this._starting;
    }

    async _open(id, options) {
        const cancelled = () => id !== this._startId;
        const abortError = () => {
            const e = new Error('camera start was cancelled');
            e.name = 'AbortError';
            return e;
        };

        try {
            const constraints = {
                audio: false,
                video: {
                    facingMode: this.facingMode,
                    width: { ideal: this.width },
                    height: { ideal: this.height }
                }
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            if (cancelled()) {
                // 待っている間に stop() された。届いたカメラは、使わずに止める
                stream.getTracks().forEach(track => track.stop());
                throw abortError();
            }
            this.stream = stream;
            this.videoElement.srcObject = stream;

            // Wait for video to load
            await new Promise((resolve, reject) => {
                let timer = null;
                const settle = (fn, arg) => {
                    clearTimeout(timer);
                    this.videoElement.onloadedmetadata = null;
                    this._abortWait = null;
                    fn(arg);
                };
                this.videoElement.onloadedmetadata = () => settle(resolve);
                this._abortWait = () => settle(reject, abortError());
                if (options.metadataTimeoutMs > 0) {
                    timer = setTimeout(() => {
                        const e = new Error('camera opened but no video arrived');
                        e.name = 'TimeoutError';
                        settle(reject, e);
                    }, options.metadataTimeoutMs);
                }
            });

            const played = this.videoElement.play();
            if (played && played.catch) played.catch(() => { /* 止められたときなど */ });

            this.isPlaying = true;
            this._processFrame(++this._loopId);
            console.log("Camera started successfully");
            return true;

        } catch (error) {
            // stop() のあとなら、片づけは済んでいる (次の起動が始まっているかもしれないので、何も触らない)
            if (cancelled()) throw error;
            console.error("Error starting camera:", error);
            this._release(); // 途中で失敗したときは、開いたカメラを残さない
            throw error;
        }
    }

    stop() {
        // 起動の途中なら、その起動を取りやめる
        this._startId++;
        this._starting = null;
        if (this._abortWait) this._abortWait();

        const wasPlaying = this.isPlaying;
        this.isPlaying = false;
        this._loopId++;
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }

        this._release();
        if (wasPlaying) console.log("Camera stopped");
    }

    _release() {
        if (this.stream) {
            this.stream.getTracks().forEach(track => track.stop());
            this.stream = null;
        }
        this.videoElement.srcObject = null;
    }

    async _processFrame(loopId) {
        if (!this.isPlaying || loopId !== this._loopId) return;

        // Ensure video is ready
        if (this.videoElement.readyState >= 2) { // 2 = HAVE_CURRENT_DATA
            await this.onFrame();
        }

        // onFrame を待つ間に止められた (または起動し直された) ときは、この繰り返しを終える
        if (!this.isPlaying || loopId !== this._loopId) return;
        this.animationId = requestAnimationFrame(() => this._processFrame(loopId));
    }
}
