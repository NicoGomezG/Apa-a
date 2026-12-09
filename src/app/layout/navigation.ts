export type ModuleKey = 'inicio' | 'finanzas' | 'agenda' | 'personas' | 'compras' | 'vehiculos' | 'salud' | 'ajustes';

export interface NavItem {
  key: ModuleKey;
  path: string;
  label: string;
  icon: string;
  /** Aparece en la barra inferior del celular; el resto va en "Más". */
  mobile: boolean;
  /** Módulo que todavía no está construido: se marca "Pronto". */
  upcoming?: boolean;
}

export interface UpcomingModule {
  key: ModuleKey;
  title: string;
  icon: string;
  summary: string;
  features: string[];
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'inicio', path: '/', label: 'Inicio', icon: 'fa-house', mobile: true },
  { key: 'finanzas', path: '/finanzas', label: 'Finanzas', icon: 'fa-wallet', mobile: true },
  { key: 'agenda', path: '/agenda', label: 'Agenda', icon: 'fa-calendar-days', mobile: true },
  { key: 'personas', path: '/personas', label: 'Personas', icon: 'fa-user-group', mobile: true },
  { key: 'salud', path: '/salud', label: 'Salud', icon: 'fa-heart-pulse', mobile: false },
  { key: 'compras', path: '/compras', label: 'Compras', icon: 'fa-cart-shopping', mobile: false, upcoming: true },
  { key: 'vehiculos', path: '/vehiculos', label: 'Vehículos', icon: 'fa-car', mobile: false, upcoming: true },
];

export const SETTINGS_ITEM: NavItem = { key: 'ajustes', path: '/ajustes', label: 'Ajustes', icon: 'fa-gear', mobile: false };

/** Módulos que todavía no están construidos. La pantalla lo dice tal cual. */
export const UPCOMING_MODULES: Record<string, UpcomingModule> = {
  compras: {
    key: 'compras',
    title: 'Compras',
    icon: 'fa-cart-shopping',
    summary: 'Listas de supermercado reutilizables e historial de precios por producto y local.',
    features: ['Listas y plantillas', 'Historial de precios', 'Comparación por unidad', 'Gasto mensual en supermercado'],
  },
  vehiculos: {
    key: 'vehiculos',
    title: 'Vehículos',
    icon: 'fa-car',
    summary: 'Mantenciones, combustible y vencimientos de revisión técnica, permiso de circulación y seguros.',
    features: ['Kilometraje e historial', 'Combustible y rendimiento', 'Mantenciones y talleres', 'Avisos por fecha o kilometraje'],
  },
};

/** true si la URL (con o sin query/hash) pertenece a alguna de las rutas. */
export function urlInSection(url: string, paths: string[]): boolean {
  const path = url.split(/[?#]/)[0]!;
  return paths.some((base) => (base === '/' ? path === '/' : path === base || path.startsWith(`${base}/`)));
}
