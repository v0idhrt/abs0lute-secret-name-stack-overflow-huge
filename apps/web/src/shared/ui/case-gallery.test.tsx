import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CaseGallery } from './case-gallery';

afterEach(cleanup);

describe('case covers', () => {
  it('busts the browser cache of the redesigned example covers', () => {
    const { container } = render(
      <CaseGallery
        title="Север"
        photos={[{ id: 'contour' }, { id: 'metric' }, { id: 'studio' }]}
      />,
    );
    expect([...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      '/cases/contour.webp?v=pd3',
      '/cases/metric.webp?v=pd3',
      '/cases/studio.webp?v=pd3',
    ]);
    for (const alt of ['Север · 1', 'Север · 2', 'Север · 3'])
      expect(screen.getByRole('img', { name: alt })).toBeInTheDocument();
  });
});
