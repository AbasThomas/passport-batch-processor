import { createInterface } from 'node:readline';
import { login, setPassword } from './login.js';

if (process.argv.includes('--if-missing') && login()) process.exit(0);
console.log('\nChoose the password people will need to open SnapID (at least 10 characters).');
console.log('It shows as you type, so check nobody is looking.');
const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'Password: ' });
rl.prompt();
for await (const text of rl) {
  const p = text.trim();
  if (p.length >= 10) {
    setPassword(p);
    console.log('Password saved.\n');
    process.exit(0);
  }
  console.log('Too short. Use at least 10 characters, such as three or four words.');
  rl.prompt();
}
process.exit(1);
