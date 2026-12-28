// From the repo root, run node --experimental-strip-types apps/web/checks/stress-site.mts.
// In a second shell run node --experimental-strip-types apps/web/checks/galaxy-stress.mts --stress.
// Only the client, local CSS and generated points are used. There are no API routes.
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const web = new URL('../', import.meta.url);
const site = new URL('.cache/galaxy-site/', web);
await mkdir(new URL('app/', site), { recursive: true });
for (const file of await readdir(new URL('app/', web))) {
  if (
    !/\.(tsx?|css)$/u.test(file) ||
    file.includes('.test.') ||
    file === 'page.tsx'
  )
    continue;
  await copyFile(new URL('app/' + file, web), new URL('app/' + file, site));
}
await copyFile(
  new URL('uneven-library.ts', import.meta.url),
  new URL('app/uneven-library.ts', site),
);
await mkdir(new URL('app/search/', site), { recursive: true });
await mkdir(new URL('app/_server/', site), { recursive: true });
await copyFile(
  new URL('app/search/page.tsx', web),
  new URL('app/search/page.tsx', site),
);
await writeFile(
  new URL('app/_server/library.ts', site),
  `
import {headers} from 'next/headers';
import {unevenLibrary} from '../uneven-library';
export async function loadDashboard(){
 const fixture=unevenLibrary(Number((await headers()).get('x-uneven'))||88);
 const groups=new Map();
 for(const point of fixture.points){
 const id=point.brain_id;
 if(!groups.has(id)) groups.set(id,{id,name:point.brain_name,searchable_note_count:0});
 groups.get(id).searchable_note_count++;
 }
 return {...fixture,brains:[...groups.values()]};
}`,
);
await writeFile(
  new URL('app/page.tsx', site),
  `
import {headers} from 'next/headers';
import {BrainMap} from './brain-map';
import {unevenLibrary} from './uneven-library';
export default async function Page({searchParams}){
 const n=Number((await headers()).get('x-uneven'));
 return <main className="map-shell"><BrainMap initialBrain={(await searchParams).brain} {...unevenLibrary([6,12,88].includes(n)?n:88)}/></main>
}`,
);
await writeFile(
  new URL('next.config.mjs', site),
  'export default {devIndicators:false}',
);
await writeFile(
  new URL('package.json', site),
  '{"private":true,"type":"module"}',
);
const server = spawn(
  process.execPath,
  [
    fileURLToPath(new URL('node_modules/next/dist/bin/next', web)),
    'dev',
    '--webpack',
    '--hostname',
    '127.0.0.1',
    '--port',
    '3467',
  ],
  { cwd: site, stdio: 'inherit', windowsHide: true },
);
server.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
