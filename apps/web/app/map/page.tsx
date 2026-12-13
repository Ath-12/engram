import { headers } from 'next/headers';
import { countMapPoints } from '../_server/library';

export default async function MapPage() {
  const host = (await headers()).get('host');
  const count = await countMapPoints(host).catch(() => {
    console.error('Engram web map could not load.');
    return null;
  });
  return (
    <main id="main" className="shell">
      <h1>Brain map</h1>
      <p className="intro">
        {count === null
          ? 'Map coordinates are temporarily unavailable.'
          : count === 0
            ? 'No map points are available yet.'
            : `${count} ${count === 1 ? 'point' : 'points'} available for the map.`}
      </p>
    </main>
  );
}
