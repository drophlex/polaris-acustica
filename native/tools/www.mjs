// copies the web app into www/ and adds the store shim for the phone edition
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync } from "fs";
const here = new URL("../", import.meta.url).pathname, web = here + "../";
rmSync(here + "www", { recursive: true, force: true }); mkdirSync(here + "www", { recursive: true });
cpSync(web + "icons", here + "www/icons", { recursive: true });
for (const f of ["manifest.webmanifest"]) cpSync(web + f, here + "www/" + f);
cpSync(here + "tools/native.js", here + "www/native.js");
let html = readFileSync(web + "index.html", "utf8");
html = html.replace(/if\("serviceWorker" in navigator&&/, 'if(!window.Capacitor&&"serviceWorker" in navigator&&');
html = html.replace("</body>", '<script src="native.js"></script>\n</body>');
writeFileSync(here + "www/index.html", html);
console.log("www ready");
