// node build.js  ->  crea la cartella docs/ da pubblicare
const fs = require('fs'), cr = require('crypto'), r = f => fs.readFileSync(__dirname + '/src/' + f, 'utf8');
const font = (n, f) => `@font-face{font-family:"${n}";font-weight:300 900;font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(__dirname + '/src/font/' + f).toString('base64')}) format("woff2")}`;
const css = font('Red Hat Display', 'display.woff2') + font('Red Hat Text', 'text.woff2') + r('style.css'), js = r('core.js') + r('ui.js');
const html = r('index.html').replace('{{HASH}}', () => `'sha256-${cr.createHash('sha256').update(js).digest('base64')}'`).replace('{{CSS}}', () => css).replace('{{JS}}', () => js);
fs.writeFileSync(__dirname + '/docs/index.html', html);
fs.writeFileSync(__dirname + '/docs/sw.js', r('sw.js').replace('{{VER}}', cr.createHash('sha256').update(html).digest('hex').slice(0, 10)));
fs.copyFileSync(__dirname + '/src/manifest.webmanifest', __dirname + '/docs/manifest.webmanifest');
console.log('docs/index.html', html.length);
