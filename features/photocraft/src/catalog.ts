import { createCatalogs } from '@sanaa/craft/catalog';
import release0245 from '../catalog/0.24.5.json' with { type: 'json' };

export const { catalogFor, listingFor, allCatalogs } = createCatalogs('photocraft-cli', [release0245]);
