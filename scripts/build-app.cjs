// Builds app/app.js + app/index.html from src/ and writes the version.
// Usage: npm run build:app   (needs: npm i -D @babel/core @babel/preset-react)
const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const [major, minor, patch] = String(pkg.version).split('.');
fs.writeFileSync(path.join(root, 'app', 'version.js'), `window.MU_APP_VERSION = 'V${major}.${minor}${patch && patch !== '0' ? '.' + patch : ''}';\n`, 'utf8');
const source = fs.readFileSync(path.join(root, 'src', 'app.jsx'), 'utf8');
const out = babel.transformSync(source, { presets: [require.resolve('@babel/preset-react')], compact: true, comments: false, sourceType: 'script', filename: 'app.jsx' });
fs.writeFileSync(path.join(root, 'app', 'app.js'), '/* Zahi Water Management - compiled from src/app.jsx */\n' + out.code, 'utf8');
const head = fs.readFileSync(path.join(root, 'src', 'shell-head.html'), 'utf8').replace(/^﻿/, '');
fs.writeFileSync(path.join(root, 'app', 'index.html'), head.trimEnd() + '\n  <script>window.zahiStorageBoot(function(){var s=document.createElement("script");s.src="app.js";document.body.appendChild(s);});</script>\n</body>\n</html>\n', 'utf8');
console.log(`Built app V${major}.${minor} (${out.code.length} bytes)`);
