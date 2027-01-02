import { BrainBrowser } from '../brain-browser';
import { headers } from 'next/headers';
import { loadDashboard } from '../_server/library';
import { SearchPanel } from '../search-panel';

export default async function Home() {
  const host = (await headers()).get('host');
  const dashboard = await loadDashboard(host).catch(() => {
    console.error('Engram web dashboard could not load.');
    return null;
  });
  return (
    <main id="main" className="shell dashboard">
      <div>
        {(dashboard?.demo ?? process.env.ENGRAM_WEB_MODE !== 'private') && (
          <p className="demo-banner">
            Synthetic demo · Read-only sample library
          </p>
        )}
        <h1>Search your memory</h1>
        <p className="intro">
          Find source-linked notes and see how much context they use.
        </p>
        <SearchPanel
          demo={dashboard?.demo ?? process.env.ENGRAM_WEB_MODE !== 'private'}
          samples={dashboard?.samples ?? []}
        />
      </div>
      <section className="brains" aria-labelledby="brains-heading">
        <h2 id="brains-heading">Browse your brains</h2>
        {!dashboard ? (
          <p>Brains are temporarily unavailable. Reload to try again.</p>
        ) : dashboard.brains.length ? (
          <BrainBrowser brains={dashboard.brains} main={dashboard.main} />
        ) : (
          <p>No brains yet.</p>
        )}
      </section>
    </main>
  );
}
