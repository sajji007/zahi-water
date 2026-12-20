const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const major = String(pkg.version || '').split('.')[0];
if (!major) throw new Error('package.json must contain a semantic version.');
fs.writeFileSync(path.join(root, 'app', 'version.js'), `window.MU_APP_VERSION = 'V${major}';\n`, 'utf8');
