export const THEME_STORAGE_KEY = "dataforge-theme";
export const LIGHT_QUERY = "(prefers-color-scheme: light)";

/** Sets the theme class before the first paint, so the page never flashes the wrong colours. */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${THEME_STORAGE_KEY}")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("${LIGHT_QUERY}").matches?"light":"dark";document.documentElement.classList.add(t)})()`;
