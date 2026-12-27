import { windowsSystemTool } from '@jini-ai/platform';
import { spawnLoggedProcess } from '@jini-ai/platform/process';

type Opener = { once(event: 'error' | 'exit', listener: (code: unknown) => void): unknown; unref(): void };
type Ports = { launch?(request: { command: string; args: string[] }): Promise<Opener>; platform?: NodeJS.Platform };

/** Some openers, such as xdg-open, run as long as the browser they start, so only an error or a failing exit is reported. */
export function openBrowser(url: string, { launch = spawnLoggedProcess, platform = process.platform }: Ports = {}) {
  const [command, ...args] = platform === 'win32'
    ? [windowsSystemTool({ relativePath: ['rundll32.exe'] }), 'url.dll,FileProtocolHandler']
    : [platform === 'darwin' ? 'open' : 'xdg-open'];
  const failed = () => process.stderr.write('Could not open a browser. Open the Studio URL or pairing link printed above.\n');
  void launch({ command: command!, args: [...args, url] }).then(child => {
    child.once('error', failed);
    child.once('exit', code => { if (code !== null && code !== 0) failed(); });
    child.unref();
  }, failed);
}
