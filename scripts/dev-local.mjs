import { spawn } from 'node:child_process';

console.log('=====================================================');
console.log('  CoFly Yerel Gelistirme & Test Ortami Baslatiliyor  ');
console.log('=====================================================');
console.log('1) CoFly Relay   -> ws://localhost:8787');
console.log('2) CoFly Desktop -> http://localhost:5173');
console.log('Ipucu: Iki ayri tarayici penceresi acip Pilot & Co-Pilot test edebilirsiniz.\n');

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const relay = spawn(npmCmd, ['--workspace=@cofly/relay', 'run', 'dev'], {
  stdio: 'inherit',
  shell: isWin,
});

const desktop = spawn(npmCmd, ['--workspace=@cofly/desktop', 'run', 'dev'], {
  stdio: 'inherit',
  shell: isWin,
});

function shutdown() {
  relay.kill();
  desktop.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
