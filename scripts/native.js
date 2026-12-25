// Builds native/desk.exe with the C# compiler that comes with Windows, if desk.cs is newer. Run with: npm run native
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const compiler = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const source = path.join(root, 'native', 'desk.cs');
const out = path.join(root, 'native', 'desk.exe');
if (!fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(source).mtimeMs) {
  execFileSync(compiler, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror+', `/out:${out}`, source], { stdio: 'inherit' });
}
console.log(out);
