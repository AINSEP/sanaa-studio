import { createCatalogs } from '@sanaa/craft/catalog';
import release0246 from '../catalog/0.24.6.json' with { type: 'json' };

export const { catalogFor, listingFor, allCatalogs } = createCatalogs('photocraft-cli', [release0246]);
