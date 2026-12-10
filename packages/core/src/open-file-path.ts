import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readlink } from 'node:fs/promises';
import { text } from 'node:stream/consumers';

// Resolve the inherited Windows file handle without reopening its pathname.
const windowsPathCommand = `
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class EngramPath {
 [DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int number);
 [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint GetFinalPathNameByHandle(IntPtr handle, StringBuilder name, uint size, uint flags);
}
'@
$buffer = [Text.StringBuilder]::new(32768)
$length = [EngramPath]::GetFinalPathNameByHandle([EngramPath]::GetStdHandle(-10), $buffer, $buffer.Capacity, 0)
if ($length -eq 0 -or $length -ge $buffer.Capacity) { exit 1 }
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::Write($buffer.ToString())
`;

export async function openedFilePath(fd: number) {
  if (process.platform === 'linux') return readlink('/proc/self/fd/' + fd);
  if (process.platform !== 'win32')
    throw new Error(
      'Import file handle verification requires Windows or Linux.',
    );

  const child = spawn(
    'pwsh.exe',
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(windowsPathCommand, 'utf16le').toString('base64'),
    ],
    {
      stdio: [fd, 'pipe', 'ignore'],
      windowsHide: true,
      timeout: 10_000,
      env: {
        ...process.env,
        POWERSHELL_TELEMETRY_OPTOUT: '1',
        POWERSHELL_UPDATECHECK: 'Off',
      },
    },
  );
  const [output, [code]] = await Promise.all([
    text(child.stdout!), // stdio always pipes stdout for this child.
    once(child, 'close'),
  ]);
  if (code !== 0 || !output.startsWith('\\\\?\\'))
    throw new Error('Could not verify the opened import file.');
  return output.startsWith('\\\\?\\UNC\\')
    ? '\\\\' + output.slice(8)
    : output.slice(4);
}
