// Aynı bilgisayarda, sahte uçaklarla iki ayrı CoFly örneği açar.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';

for (const name of ['captain', 'first-officer']) {
  spawn(electron, ['.', '--mock', `--user-data-dir=${join(tmpdir(), `cofly-${name}`)}`], { stdio: 'inherit' });
}
