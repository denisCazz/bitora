/** Colori delle botteghe: gli stessi nella via della home e nelle testate interne. */
export interface ShopLook {
  sign: string;
  wall: string;
  text: string;
  awning: string;
  /** Altezza dell'insegna in rem. */
  h: number;
}

export const shopLooks: Record<string, ShopLook> = {
  'garavella-7': { sign: 'Garavella 7', wall: '#0f3d28', text: '#fff', awning: '#cc2d18', h: 7.5 },
  'sartoria-kristina': {
    sign: 'Sartoria Kristina',
    wall: '#fff',
    text: '#10291c',
    awning: '#17633d',
    h: 9.5,
  },
  'mistral-impianti': {
    sign: 'Mistral Impianti',
    wall: '#cc2d18',
    text: '#fff',
    awning: '#0f3d28',
    h: 6.5,
  },
  dalina: { sign: 'D’Alina', wall: '#f0f4ee', text: '#10291c', awning: '#cc2d18', h: 8.5 },
  'speedy-pizza': {
    sign: 'Speedy Pizza',
    wall: '#17633d',
    text: '#fff',
    awning: '#e39a00',
    h: 7,
  },
  'agriturismo-la-natura': {
    sign: 'La Natura',
    wall: '#fff',
    text: '#10291c',
    awning: '#cc2d18',
    h: 9,
  },
  ricambixstufe: {
    sign: 'RicambiXStufe',
    wall: '#0f3d28',
    text: '#fff',
    awning: '#e39a00',
    h: 7.5,
  },
};
