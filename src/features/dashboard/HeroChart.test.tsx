// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { createDemoDataset } from '../../demo/dataset';
import { HeroChart } from './HeroChart';

afterEach(cleanup);

it('shows a London line quoted in pence as pence, like the rest of the app', async () => {
  const demo = createDemoDataset('2026-01-01T00:00:00.000Z');
  const dataset = {
    ...demo,
    metadata: {
      ...demo.metadata,
      listing: { ...demo.metadata.listing, currency: 'GBX' },
    },
  };
  const last = dataset.candles.at(-1)!.close;
  render(
    <HeroChart
      load={async () => dataset}
      onOpen={() => {}}
      openLabel="Open the full chart"
    />,
  );
  const pence = `${last.toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}p`;
  expect(await screen.findByText(pence)).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: new RegExp(`to ${pence} on`) }),
  ).toBeInTheDocument();
});
