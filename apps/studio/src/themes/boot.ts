import { applyAppearance } from './appearance-runtime.js';
import { readAppearance, systemSchemeQuery } from './preference.js';

const { preference, custom } = readAppearance();
applyAppearance(preference, matchMedia(systemSchemeQuery).matches, custom);
