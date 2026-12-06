/**
 * EnvCheck.js
 * 利用環境の判定と、困ったときの案内文。
 *  - LINE・Instagram などアプリ内ブラウザの判定 (カメラやマイクが使えないことが多い)
 *  - 端末の種類ごとの「カメラとマイクを許可する手順」
 * Exported as global object for non-module usage
 */
window.EnvCheck = (function () {
    'use strict';

    /** アプリ内ブラウザの名前を返す。通常のブラウザなら null */
    function inAppBrowser(ua) {
        ua = ua || (typeof navigator !== 'undefined' ? navigator.userAgent : '');
        if (/\bLine\//i.test(ua)) return 'LINE';
        if (/Instagram/i.test(ua)) return 'Instagram';
        if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'Facebook';
        if (/MicroMessenger/i.test(ua)) return 'WeChat';
        if (/KAKAOTALK/i.test(ua)) return 'KakaoTalk';
        if (/\bTwitter/i.test(ua)) return 'X';
        return null;
    }

    /** 'ios' | 'android' | 'mac' | 'windows' | 'other' */
    function platform(ua, maxTouchPoints) {
        ua = ua || (typeof navigator !== 'undefined' ? navigator.userAgent : '');
        const touch = maxTouchPoints != null ? maxTouchPoints
            : (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);
        if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
        // iPadOS の Safari は Mac と名乗るので、タッチ操作の有無で見分ける
        if (/Macintosh/i.test(ua) && touch > 1) return 'ios';
        if (/Android/i.test(ua)) return 'android';
        if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
        if (/Windows/i.test(ua)) return 'windows';
        return 'other';
    }

    function isSafari(ua) {
        ua = ua || (typeof navigator !== 'undefined' ? navigator.userAgent : '');
        return /Safari/i.test(ua) && !/Chrome|CriOS|Edg|Firefox|FxiOS/i.test(ua);
    }

    // 端末ごとの許可の手順 (上から順に操作する)
    const PERMISSION_STEPS = {
        ios: {
            label: 'iPhone・iPad',
            steps: [
                'アドレスバーのはしにあるマーク（「ぁあ」など）を押します',
                '「Webサイトの設定」を押します',
                '「カメラ」と「マイク」を「許可」にします',
                'このページを読み込み直します'
            ]
        },
        android: {
            label: 'Android',
            steps: [
                'アドレスバーの左にある鍵などのマークを押します',
                '「権限」または「サイトの設定」を押します',
                '「カメラ」と「マイク」を「許可」にします',
                'このページを読み込み直します'
            ]
        },
        macSafari: {
            label: 'Mac の Safari',
            steps: [
                '画面のいちばん上のメニューで「Safari」を押し、「設定」を開きます',
                '「Webサイト」を選び、左の一覧から「カメラ」と「マイク」を順に選びます',
                'このページの欄を「許可」にします',
                'このページを読み込み直します'
            ]
        },
        desktop: {
            label: 'パソコン',
            steps: [
                'アドレスバーの左にある鍵などのマークを押します',
                '「カメラ」と「マイク」を「許可」にします',
                'このページを読み込み直します'
            ]
        }
    };

    /** 端末 (と、Mac では Safari かどうか) に合った許可の手順 */
    function permissionSteps(p, safari) {
        if (p === 'ios' || p === 'android') return PERMISSION_STEPS[p];
        const isSaf = safari != null ? safari : isSafari();
        if (p === 'mac' && isSaf) return PERMISSION_STEPS.macSafari;
        return PERMISSION_STEPS.desktop;
    }

    /** LINE でアプリの外のブラウザで開くための URL (LINE の公式機能) */
    function externalBrowserUrl(href) {
        try {
            const u = new URL(href || location.href);
            u.searchParams.set('openExternalBrowser', '1');
            return u.toString();
        } catch (e) {
            return href || '';
        }
    }

    return { inAppBrowser, platform, isSafari, permissionSteps, PERMISSION_STEPS, externalBrowserUrl };
})();
