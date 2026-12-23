// Reassembles the split page (shell index.html + css/ + js/ + img/) back into the
// single-file page source, so tests written against the old monolith keep checking
// the same content. Every reference must match exactly once; a renamed asset or a
// changed tag fails loudly here instead of silently testing a partial page.
import fs from "node:fs";

const pub = (f) => new URL(`../public/${f}`, import.meta.url);
const read = (f) => fs.readFileSync(pub(f), "utf8");
const dataUri = (f, mime) =>
  `data:${mime};base64,${fs.readFileSync(pub(f)).toString("base64")}`;

export const shellSource = () => read("index.html");

export function pageSource() {
  let s = shellSource();
  const once = (old, next, label) => {
    const n = s.split(old).length - 1;
    if (n !== 1) throw new Error(`page_source: ${label} matched ${n} times`);
    s = s.replace(old, () => next);
  };
  // BA print-image preloads exist only in the split shell.
  once('<link rel="preload" as="image" href="/img/ba-header.jpg">' +
       '<link rel="preload" as="image" href="/img/ba-footer.jpg">\n', "", "preload");
  once('<link rel="stylesheet" href="/css/main.css?v=20261223z18">',
       `<style>${read("css/main.css")}</style>`, "css/main.css");
  once('<link rel="stylesheet" href="/css/theme.css?v=20261223z18">',
       `<style id="fc-theme">\n${read("css/theme.css")}</style>`, "css/theme.css");
  once('<script src="/js/theme.js?v=20261223z18"></script>',
       `<script>\n${read("js/theme.js")}</script>`, "js/theme.js");
  once("--lg-photo:url('/img/login.jpg')",
       `--lg-photo:url('${dataUri("img/login.jpg", "image/jpeg")}')`, "img/login.jpg");
  once('<img id="lgLogo" src="/img/logo.png"',
       `<img id="lgLogo" src="${dataUri("img/logo.png", "image/png")}"`, "img/logo.png");
  let main = read("js/main.js");
  for (const [key, f] of [["h", "img/ba-header.jpg"], ["f", "img/ba-footer.jpg"]]) {
    const old = `${key}:"/${f}"`;
    if (main.split(old).length - 1 !== 1) throw new Error(`page_source: ${f} in js/main.js`);
    main = main.replace(old, () => `${key}:"${dataUri(f, "image/jpeg")}"`);
  }
  once('<script src="/js/qrcode.js?v=20261223z18"></script>', `<script>${read("js/qrcode.js")}</script>`, "js/qrcode.js");
  once('<script src="/js/main.js?v=20261223z18"></script>', `<script>${main}</script>`, "js/main.js");
  return s;
}
