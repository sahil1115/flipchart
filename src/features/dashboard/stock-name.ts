import type { Listing } from '../../data/types';
import { sampleNameNote } from '../../sample/catalog';

/** The company's name; the preview's "(sample prices)" is said once instead. */
export const stockName = ({ name, symbol }: Listing) =>
  name?.replace(sampleNameNote, '') || symbol;
