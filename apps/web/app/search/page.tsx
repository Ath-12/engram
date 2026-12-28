import { brainTitle } from '../map-model';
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
      <aside className="brains" aria-labelledby="brains-heading">
        <h2 id="brains-heading">Brains</h2>
        {!dashboard ? (
          <p>Brains are temporarily unavailable. Reload to try again.</p>
        ) : dashboard.brains.length ? (
          <ul>
            {dashboard.brains.map((brain) => (
              <li key={brain.id}>
                <strong>{brainTitle(brain.name)}</strong>
                <span>
                  {brain.searchable_note_count}{' '}
                  {brain.searchable_note_count === 1 ? 'note' : 'notes'}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>No brains yet.</p>
        )}
      </aside>
    </main>
  );
}
