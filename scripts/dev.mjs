import { spawn } from 'node:child_process';

function runNpm(prefix, script) {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', `npm --prefix ${prefix} run ${script}`], {
      stdio: 'inherit',
    });
  }
  return spawn('npm', ['--prefix', prefix, 'run', script], {
    stdio: 'inherit',
  });
}

const serverProc = runNpm('server', 'dev');
const clientProc = runNpm('client', 'dev');

function shutdown() {
  serverProc.kill();
  clientProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

serverProc.on('exit', (code) => {
  if (code && code !== 0) {
    clientProc.kill();
    process.exit(code);
  }
});

clientProc.on('exit', (code) => {
  if (code && code !== 0) {
    serverProc.kill();
    process.exit(code);
  }
});
