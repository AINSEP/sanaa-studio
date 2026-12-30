import { createCatalogs } from '@sanaa/craft/catalog';
import release0246 from '../catalog/0.24.6.json' with { type: 'json' };
import unavailable0246 from '../catalog/0.24.6.unavailable.json' with { type: 'json' };
import { photoHygiene } from './command-checks.js';

export const { catalogFor, listingFor, allCatalogs } = createCatalogs('photocraft-cli', [release0246], { unavailable: [unavailable0246], revertTool: photoHygiene.revertTool });
