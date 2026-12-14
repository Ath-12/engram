import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readlink } from 'node:fs/promises';
import { text } from 'node:stream/consumers';

// Resolve the inherited Windows file handle without reopening its pathname.
const windowsPathCommand = `
$ErrorActionPreference = 'Stop'
# Declare the two native calls in memory so Windows PowerShell doesn't compile to its temp directory.
$name = [Reflection.AssemblyName]::new('EngramFileHandle')
if ($PSVersionTable.PSEdition -eq 'Desktop') {
  $assembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly($name, 'Run')
} else {
  $assembly = [Reflection.Emit.AssemblyBuilder]::DefineDynamicAssembly($name, 'Run')
}
$type = $assembly.DefineDynamicModule('Native').DefineType('EngramPath', 'Public, Abstract, Sealed')
function Add-NativeMethod([string] $name, [type] $result, [type[]] $parameters) {
  $method = $type.DefinePInvokeMethod($name, 'kernel32.dll', 'Public, Static, PinvokeImpl',
    'Standard', $result, $parameters, 'Winapi', 'Unicode')
  $method.SetImplementationFlags($method.GetMethodImplementationFlags() -bor [Reflection.MethodImplAttributes]::PreserveSig)
}
Add-NativeMethod 'GetStdHandle' ([IntPtr]) @([int])
Add-NativeMethod 'GetFinalPathNameByHandleW' ([uint32]) @([IntPtr], [Text.StringBuilder], [uint32], [uint32])
$native = $type.CreateType()
$buffer = [Text.StringBuilder]::new(32768)
$length = $native::GetFinalPathNameByHandleW($native::GetStdHandle(-10), $buffer, $buffer.Capacity, 0)
if ($length -eq 0 -or $length -ge $buffer.Capacity) { exit 1 }
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::Write($buffer.ToString())
`;

export class ImportFileVerificationError extends Error {
  constructor() {
    super(
      'Could not verify the opened import file. Enable PowerShell 7 (pwsh.exe) or Windows PowerShell 5.1 (powershell.exe), then retry.',
    );
  }
}

export async function openedFilePath(fd: number) {
  if (process.platform === 'linux') return readlink('/proc/self/fd/' + fd);
  if (process.platform !== 'win32')
    throw new Error(
      'Import file handle verification requires Windows or Linux.',
    );

  return windowsOpenedFilePath(fd);
}

export async function windowsOpenedFilePath(
  fd: number,
  readPath = readWindowsOpenedFilePath,
) {
  for (const executable of ['pwsh.exe', 'powershell.exe']) {
    try {
      const output = await readPath(executable, fd);
      if (output.startsWith('\\\\?\\UNC\\')) return '\\\\' + output.slice(8);
      if (output.startsWith('\\\\?\\')) return output.slice(4);
    } catch {
      // Try the other shell when this one cannot verify the handle.
    }
  }
  throw new ImportFileVerificationError();
}

async function readWindowsOpenedFilePath(executable: string, fd: number) {
  const child = spawn(
    executable,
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
        // Node's child-process diagnostics can print this environment.
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        NODE_ENV: process.env.NODE_ENV,
        POWERSHELL_TELEMETRY_OPTOUT: '1',
        POWERSHELL_UPDATECHECK: 'Off',
      },
    },
  );
  const [output, [code]] = await Promise.all([
    text(child.stdout!), // stdio always pipes stdout for this child.
    once(child, 'close'),
  ]);
  if (code !== 0) throw new ImportFileVerificationError();
  return output;
}
