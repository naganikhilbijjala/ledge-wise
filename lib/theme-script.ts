/** Where each device keeps its light / dark choice (components/theme.tsx). */
export const THEME_KEY = "ledgewise-theme";

/** Runs in <head> before the page paints, so dark mode never flashes white. */
export const themeScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);}catch(e){}})();`;
