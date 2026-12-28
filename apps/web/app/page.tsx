import { headers } from 'next/headers';
import { loadMapDashboard } from './_server/library';
import { BrainMap } from './brain-map';

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ brain?: string }>;
}) {
  const host = (await headers()).get('host');
  const map = await loadMapDashboard(host).catch(() => {
    console.error('Engram web map could not load.');
    return null;
  });
  return (
    <main id="main" className="map-shell">
      {map ? (
        <BrainMap {...map} initialBrain={(await searchParams).brain} />
      ) : (
        <>
          {process.env.ENGRAM_WEB_MODE !== 'private' && (
            <p className="demo-banner">
              Synthetic demo · Read-only sample library
            </p>
          )}
          <h1>Brain map</h1>
          <p role="alert">
            Map coordinates are temporarily unavailable. Reload to try again.
          </p>
        </>
      )}
    </main>
  );
}
