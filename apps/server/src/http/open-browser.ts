import { spawn } from 'node:child_process';

export function openBrowser(url: string) {
  const command = process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler']
    : [process.platform === 'darwin' ? 'open' : 'xdg-open'];
  const child = spawn(command[0]!, [...command.slice(1), url], {
    stdio: 'ignore', windowsHide: true, signal: AbortSignal.timeout(15_000),
  });
  const failed = () => process.stderr.write('Could not open a browser. Open the Studio URL or pairing link printed above.\n');
  child.once('error', failed);
  child.once('exit', code => { if (code !== null && code !== 0) failed(); });
  child.unref();
}
