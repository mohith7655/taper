// Builds dist/Taper-win32-x64/Taper.exe. Run with: npm run package
// To build somewhere else, set TAPER_OUT or put a local.json in the project folder (it is not in git):
//   { "out": "D:\\Apps\\Taper", "cache": "D:\\Caches\\electron" }
// "cache" is where the Electron download is kept. Both are optional.
import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import './native.js';

const root = path.resolve(import.meta.dirname, '..');
const keep = ['/main.js', '/store.js', '/wallpaper.js', '/preload.cjs', '/package.json', '/src', '/assets'];
const localFile = path.join(root, 'local.json');
const local = fs.existsSync(localFile) ? JSON.parse(fs.readFileSync(localFile, 'utf8')) : {};
const out = path.resolve(process.env.TAPER_OUT ?? local.out ?? path.join(root, 'dist'));
const cacheRoot = process.env.electron_config_cache ?? local.cache;

const [made] = await packager({
  dir: root,
  out,
  name: 'Taper',
  platform: 'win32',
  arch: 'x64',
  overwrite: true,
  asar: true,
  extraResource: [path.join(root, 'native', 'desk.exe')],
  prune: false, // nothing from node_modules is shipped
  icon: path.join(root, 'assets', 'icon.ico'),
  appCopyright: '',
  win32metadata: { CompanyName: 'Taper', FileDescription: 'Taper', ProductName: 'Taper' },
  download: cacheRoot ? { cacheRoot } : {},
  ignore: (file) => file !== '' && !keep.some((k) => file === k || file.startsWith(k + '/')),
});
// Outside the project folder the program has to be told where the tasks are.
if (path.relative(root, out).startsWith('..') || path.isAbsolute(path.relative(root, out))) {
  fs.writeFileSync(path.join(made, 'data-folder.txt'), path.join(root, 'data'));
}
console.log(path.join(made, 'Taper.exe'));
