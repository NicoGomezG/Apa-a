// Deudas por persona: junta las anotadas a mano con las de los gastos compartidos, todo en pesos.
// Una persona = tu contacto (si calza) o el nombre escrito, sin distinguir mayúsculas.

import type { DebtDirection, DebtsOverview } from './finance.models';

export interface PersonBalance {
  key: string;
  name: string;
  contactId: string | null;
  /** Lo que esta persona te debe (en pesos). */
  owedToMe: bigint;
  /** Lo que tú le debes (en pesos). */
  iOwe: bigint;
  /** > 0: te debe · < 0: le debes. */
  net: bigint;
  /** Cuántas deudas a mano y de grupos pendientes suma. */
  count: number;
}

export interface ClpTotals {
  owedToMe: bigint;
  iOwe: bigint;
  /** Personas con algo pendiente en cada sentido. */
  owedPeople: number;
  owePeople: number;
  /** Deudas en otra moneda que quedaron fuera del total (sin tipo de cambio). */
  missing: number;
}

interface Pending {
  key: string;
  name: string;
  contactId: string | null;
  direction: DebtDirection;
  clp: bigint | null;
}

export const personKey = (contactId: string | null, name: string) => contactId ?? `nombre:${name.trim().toLowerCase()}`;

/** Lo pendiente de las deudas a mano y de los grupos, con su persona. */
function pendingItems(overview: DebtsOverview): Pending[] {
  const manual = overview.debts
    .filter((debt) => debt.status === 'pending')
    .map((debt) => ({
      key: personKey(debt.contactId, debt.personName),
      name: debt.personName,
      contactId: debt.contactId,
      direction: debt.direction,
      clp: debt.pendingClp === null || debt.pendingClp === undefined ? null : BigInt(debt.pendingClp),
    }));
  const groups = overview.groups
    .filter((item) => item.status === 'pending')
    .map((item) => ({
      key: personKey(item.contactId, item.personName),
      name: item.personName,
      contactId: item.contactId,
      direction: item.direction,
      clp: item.pendingClp === null ? null : BigInt(item.pendingClp),
    }));
  return [...manual, ...groups];
}

/** Saldo con cada persona, de quien más te debe a quien más le debes. */
export function personBalances(overview: DebtsOverview): PersonBalance[] {
  const people = new Map<string, PersonBalance>();
  for (const item of pendingItems(overview)) {
    const person = people.get(item.key) ?? {
      key: item.key,
      name: item.name,
      contactId: item.contactId,
      owedToMe: 0n,
      iOwe: 0n,
      net: 0n,
      count: 0,
    };
    person.count += 1;
    if (item.clp !== null) {
      if (item.direction === 'owed_to_me') person.owedToMe += item.clp;
      else person.iOwe += item.clp;
    }
    person.net = person.owedToMe - person.iOwe;
    people.set(item.key, person);
  }
  return [...people.values()].sort((a, b) => (b.net > a.net ? 1 : b.net < a.net ? -1 : a.name.localeCompare(b.name)));
}

/** "Te deben" y "Debes" en pesos, sumando deudas a mano y gastos compartidos. */
export function clpTotals(overview: DebtsOverview): ClpTotals {
  const totals: ClpTotals = { owedToMe: 0n, iOwe: 0n, owedPeople: 0, owePeople: 0, missing: 0 };
  const owed = new Set<string>();
  const owe = new Set<string>();
  for (const item of pendingItems(overview)) {
    (item.direction === 'owed_to_me' ? owed : owe).add(item.key);
    if (item.clp === null) totals.missing += 1;
    else if (item.direction === 'owed_to_me') totals.owedToMe += item.clp;
    else totals.iOwe += item.clp;
  }
  totals.owedPeople = owed.size;
  totals.owePeople = owe.size;
  return totals;
}

/** Saldo de cada contacto (para la lista de Personas). */
export function balancesByContact(overview: DebtsOverview): Map<string, PersonBalance> {
  return new Map(
    personBalances(overview)
      .filter((person) => person.contactId !== null)
      .map((person) => [person.contactId!, person]),
  );
}

/** Una opción del selector de persona al anotar una deuda. `value` = `personKey`. */
export interface PersonOption {
  value: string;
  name: string;
  contactId: string | null;
  /** Lo pendiente con esta persona en el sentido elegido (en pesos). */
  pendingClp: bigint;
}

export interface PersonChoices {
  /** Quienes ya te deben (o a quienes ya les debes), de más a menos. */
  current: PersonOption[];
  /** Otras personas de tus deudas y gastos compartidos (saldadas o en el otro sentido). */
  history: PersonOption[];
  /** Contactos con los que todavía no hay deudas. */
  contacts: PersonOption[];
}

/** Arma el selector de persona: primero quienes ya están en tus deudas, después el resto de tus contactos. */
export function personChoices(
  overview: DebtsOverview,
  contacts: { id: string; name: string }[],
  direction: DebtDirection,
): PersonChoices {
  const contactNames = new Map(contacts.map((contact) => [contact.id, contact.name]));
  const known = new Map<string, PersonOption & { pending: boolean }>();
  const all = [
    ...overview.debts.map((debt) => ({ ...debt, pending: debt.status === 'pending', clp: debt.pendingClp ?? null })),
    ...overview.groups.map((item) => ({ ...item, pending: item.status === 'pending', clp: item.pendingClp })),
  ];
  for (const item of all) {
    const value = personKey(item.contactId, item.personName);
    const option = known.get(value) ?? {
      value,
      name: (item.contactId && contactNames.get(item.contactId)) || item.personName,
      contactId: item.contactId,
      pendingClp: 0n,
      pending: false,
    };
    if (item.pending && item.direction === direction) {
      option.pending = true;
      if (item.clp !== null) option.pendingClp += BigInt(item.clp);
    }
    known.set(value, option);
  }
  const byName = (a: PersonOption, b: PersonOption) => a.name.localeCompare(b.name, 'es');
  const strip = ({ pending: _pending, ...option }: PersonOption & { pending: boolean }): PersonOption => option;
  const list = [...known.values()];
  return {
    current: list
      .filter((option) => option.pending)
      .sort((a, b) => (b.pendingClp > a.pendingClp ? 1 : b.pendingClp < a.pendingClp ? -1 : byName(a, b)))
      .map(strip),
    history: list.filter((option) => !option.pending).sort(byName).map(strip),
    contacts: contacts
      .filter((contact) => !known.has(contact.id))
      .map((contact) => ({ value: contact.id, name: contact.name, contactId: contact.id, pendingClp: 0n }))
      .sort(byName),
  };
}
