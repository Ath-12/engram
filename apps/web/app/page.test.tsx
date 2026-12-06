import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import Home from './page';

test('renders the Engram home page', () => {
  expect(renderToStaticMarkup(<Home />)).toContain('<h1>Engram</h1>');
});
