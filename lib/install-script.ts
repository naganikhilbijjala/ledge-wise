/** Fired on window when Chrome's install offer arrives, or is used up. */
export const INSTALL_EVENT = "ledgewise-install";

/**
 * Runs in <head>: Chrome can offer the install before React has loaded, and offers it only once,
 * so keep the offer for the "Install app" button (components/install-app.tsx).
 */
export const installScript = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__installPrompt=e;window.dispatchEvent(new Event("${INSTALL_EVENT}"));});`;
