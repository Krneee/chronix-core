const titlebarMinBtn = document.getElementById('titlebar-min');
const titlebarMaxBtn = document.getElementById('titlebar-max');
const titlebarCloseBtn = document.getElementById('titlebar-close');

const MAXIMIZE_ICON = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1"><rect x="0.5" y="0.5" width="9" height="9" /></svg>';
const RESTORE_ICON = '<svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1"><rect x="2.5" y="0.5" width="7" height="7" /><path d="M0.5 2.5V9.5H7.5" /></svg>';

function setMaximizedIcon(isMaximized) {
    titlebarMaxBtn.innerHTML = isMaximized ? RESTORE_ICON : MAXIMIZE_ICON;
    titlebarMaxBtn.title = isMaximized ? 'Restore' : 'Maximize';
}

if (window.chronixWindow) {
    titlebarMinBtn.addEventListener('click', () => chronixWindow.minimize());
    titlebarMaxBtn.addEventListener('click', () => chronixWindow.maximizeToggle());
    titlebarCloseBtn.addEventListener('click', () => chronixWindow.close());
    chronixWindow.isMaximized().then(setMaximizedIcon);
    chronixWindow.onMaximizedChange(setMaximizedIcon);
}

const mainFrame = document.getElementById('main-frame');
const overlayFrame = document.getElementById('overlay-frame');
const shellBar = document.getElementById('shell-bar');
const barLabel = document.getElementById('bar-label');
const barDetail = document.getElementById('bar-detail');
const barMuteBtn = document.getElementById('bar-mute-btn');
const barLeaveBtn = document.getElementById('bar-leave-btn');

let voiceActive = false;
let callActive = false;
let voiceChannelName = '';
let callPartnerName = '';
let mutedLocally = false;
let currentMode = null; // 'voice' | 'call'

function t(key) {
    return window.ChronixI18n ? ChronixI18n.t(key) : key;
}

function updateBar() {
    if (voiceActive) {
        currentMode = 'voice';
        shellBar.className = 'active voice';
        barLabel.textContent = t('voice.connected');
        barDetail.textContent = voiceChannelName ? `#${voiceChannelName}` : '';
        barMuteBtn.style.display = '';
        barLeaveBtn.textContent = t('voice.leaveBtn');
    } else if (callActive) {
        currentMode = 'call';
        shellBar.className = 'active call';
        barLabel.textContent = t('voice.inCall');
        barDetail.textContent = callPartnerName;
        barMuteBtn.style.display = 'none';
        barLeaveBtn.textContent = t('voice.hangupBtn');
    } else {
        currentMode = null;
        shellBar.className = '';
    }
}

function showOverlay(url) {
    overlayFrame.src = url;
    overlayFrame.classList.add('active');
}

function hideOverlay() {
    overlayFrame.classList.remove('active');
}

function handleNavigate(url) {
    if (!url) return;
    // Strip leading relative path segments so all URLs are relative to app root
    const normalized = url.replace(/^(\.\.\/)+(\.\.\/)*/, '').replace(/^\.\//, '');

    if (normalized.startsWith('html/login/') || normalized.startsWith('html/register/')) {
        hideOverlay();
        mainFrame.src = normalized;
    } else if (normalized === 'index.html' || normalized.startsWith('index.html?') || normalized === '') {
        // Go back to the main server view without reloading it
        hideOverlay();
    } else {
        // DMs, settings, etc. → overlay frame
        showOverlay(normalized);
    }
}

window.addEventListener('message', ({ data }) => {
    if (!data || !data.type) return;
    switch (data.type) {
        case 'login-success':
            hideOverlay();
            mainFrame.src = 'index.html';
            break;
        case 'navigate':
            handleNavigate(data.url);
            break;
        case 'logout':
            voiceActive = false;
            callActive = false;
            mutedLocally = false;
            barMuteBtn.textContent = t('voice.mute');
            updateBar();
            hideOverlay();
            mainFrame.src = 'html/login/login.html';
            break;
        case 'voice-joined':
            voiceActive = true;
            voiceChannelName = data.channelName || '';
            updateBar();
            break;
        case 'voice-left':
            voiceActive = false;
            mutedLocally = false;
            barMuteBtn.textContent = t('voice.mute');
            updateBar();
            break;
        case 'dm-call-active':
            callActive = true;
            callPartnerName = data.partnerName || '';
            updateBar();
            break;
        case 'dm-call-ended':
            callActive = false;
            updateBar();
            break;
        case 'theme-changed':
            document.documentElement.setAttribute('data-theme', data.theme);
            // Relay to whichever frame didn't originate the change (posting to
            // both is harmless — applying the same theme twice is a no-op).
            mainFrame.contentWindow.postMessage(data, '*');
            if (overlayFrame.classList.contains('active')) overlayFrame.contentWindow.postMessage(data, '*');
            break;
        case 'language-changed':
            mainFrame.contentWindow.postMessage(data, '*');
            if (overlayFrame.classList.contains('active')) overlayFrame.contentWindow.postMessage(data, '*');
            break;
        case 'call-ring-resolved':
            // Both frames keep their own hub connection and may ring for the same
            // incoming call independently; relay so whichever didn't handle the
            // accept/decline stops its own card and ringtone too.
            mainFrame.contentWindow.postMessage(data, '*');
            if (overlayFrame.classList.contains('active')) overlayFrame.contentWindow.postMessage(data, '*');
            break;
    }
});

barMuteBtn.addEventListener('click', () => {
    if (currentMode !== 'voice') return;
    mutedLocally = !mutedLocally;
    barMuteBtn.textContent = mutedLocally ? t('voice.unmute') : t('voice.mute');
    mainFrame.contentWindow.postMessage({ type: 'shell-set-muted', muted: mutedLocally }, '*');
});

barLeaveBtn.addEventListener('click', () => {
    if (currentMode === 'voice') {
        mainFrame.contentWindow.postMessage({ type: 'shell-leave-voice' }, '*');
    } else if (currentMode === 'call') {
        overlayFrame.contentWindow.postMessage({ type: 'shell-end-call' }, '*');
    }
});

if (typeof module !== "undefined" && module.exports) {
    module.exports = { updateBar, showOverlay, hideOverlay, handleNavigate, t, setMaximizedIcon };
}
