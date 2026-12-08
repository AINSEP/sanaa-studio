export const fontChoices = [
  { id: 'theme', label: 'Theme default', family: '' },
  { id: 'inter-tight', label: 'Inter Tight', family: 'Inter Tight Variable' },
  { id: 'geist', label: 'Geist', family: 'Geist Variable' },
  { id: 'dm-sans', label: 'DM Sans', family: 'DM Sans Variable' },
  { id: 'manrope', label: 'Manrope', family: 'Manrope Variable' },
  { id: 'space-grotesk', label: 'Space Grotesk', family: 'Space Grotesk Variable' },
] as const;

export type FontId = typeof fontChoices[number]['id'];
export const fontPackages = ['inter-tight', 'geist', 'dm-sans', 'manrope', 'space-grotesk', 'geist-mono', 'jetbrains-mono'] as const;

export function uiFont(family: string) { return "'" + family + "', system-ui, sans-serif"; }
