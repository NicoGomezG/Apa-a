import { describe, expect, it } from 'vitest';
import { balancesByContact, clpTotals, personBalances, personChoices } from './debts.overview';
import type { Debt, DebtsOverview, GroupDebt } from './finance.models';

const debt = (data: Partial<Debt>): Debt =>
  ({
    id: 'd',
    direction: 'owed_to_me',
    contactId: null,
    personName: 'Pedro',
    status: 'pending',
    pending: '0',
    pendingClp: '0',
    currency: 'CLP',
    ...data,
  }) as Debt;

const group = (data: Partial<GroupDebt>): GroupDebt => ({
  key: 'g',
  groupId: 'g1',
  groupName: 'Asado',
  groupDate: null,
  shared: false,
  direction: 'owed_to_me',
  personName: 'Cami',
  contactId: 'c1',
  amount: '0',
  currency: 'CLP',
  status: 'pending',
  date: null,
  pendingClp: '0',
  ...data,
});

describe('deudas por persona', () => {
  const overview: DebtsOverview = {
    debts: [
      debt({ contactId: 'c1', personName: 'Camila', pendingClp: '8000' }),
      debt({ personName: 'pedro ', direction: 'i_owe', pendingClp: '9500', currency: 'USD' }),
      debt({ personName: 'Ana', status: 'paid', pendingClp: '0' }),
      debt({ personName: 'Juan', pendingClp: null, currency: 'EUR' }),
    ],
    groups: [
      group({ pendingClp: '4000' }),
      group({ direction: 'i_owe', pendingClp: '1000', key: 'g2' }),
      group({ contactId: null, personName: 'Pedro', pendingClp: '500', key: 'g3' }),
      group({ status: 'settled', pendingClp: '0', amount: '10000', key: 'g4' }),
    ],
  };

  it('junta deudas a mano y de grupos por contacto o por nombre, en pesos', () => {
    const people = personBalances(overview);
    expect(people.map((person) => [person.name, person.net])).toEqual([
      ['Camila', 11_000n], // 8.000 a mano + 4.000 del asado − 1.000 que le debo
      ['Juan', 0n], // en euros sin tipo de cambio: aparece pero no suma
      ['pedro ', -9_000n], // 9.500 que le debo − 500 que me debe en el grupo
    ]);
    expect(people[0]).toMatchObject({ owedToMe: 12_000n, iOwe: 1_000n, count: 3 });
  });

  it('totales en pesos; los grupos saldados y las pagadas no suman', () => {
    expect(clpTotals(overview)).toEqual({ owedToMe: 12_500n, iOwe: 10_500n, owedPeople: 3, owePeople: 2, missing: 1 });
  });

  it('saldo por contacto para la lista de Personas', () => {
    const map = balancesByContact(overview);
    expect([...map.keys()]).toEqual(['c1']);
    expect(map.get('c1')?.net).toBe(11_000n);
  });
});

describe('selector de persona al anotar una deuda', () => {
  const overview: DebtsOverview = {
    debts: [
      debt({ contactId: 'c1', personName: 'Camila', pendingClp: '8000' }),
      debt({ personName: 'Pedro', pendingClp: '20000' }),
      debt({ personName: 'pedro', pendingClp: '1000' }),
      debt({ personName: 'Ana', status: 'paid', pendingClp: '0' }),
      debt({ personName: 'Luis', direction: 'i_owe', pendingClp: '5000' }),
    ],
    groups: [group({ personName: 'Vale', contactId: null, pendingClp: '3000' })],
  };
  const contacts = [
    { id: 'c1', name: 'Camila Rojas' },
    { id: 'c2', name: 'Zoe' },
    { id: 'c3', name: 'Bruno' },
  ];

  it('primero quienes ya te deben (de más a menos), sin repetir a la misma persona', () => {
    const { current, history, contacts: others } = personChoices(overview, contacts, 'owed_to_me');
    expect(current.map((option) => [option.name, option.pendingClp])).toEqual([
      ['Pedro', 21000n],
      ['Camila Rojas', 8000n],
      ['Vale', 3000n],
    ]);
    expect(current[0]!.value).toBe('nombre:pedro');
    expect(current[1]).toMatchObject({ value: 'c1', contactId: 'c1' });
    // Saldadas o del otro sentido quedan aparte; los contactos sin deudas, al final.
    expect(history.map((option) => option.name)).toEqual(['Ana', 'Luis']);
    expect(others.map((option) => option.name)).toEqual(['Bruno', 'Zoe']);
  });

  it('en "Debo" cambia quién va primero', () => {
    const { current, history } = personChoices(overview, contacts, 'i_owe');
    expect(current.map((option) => option.name)).toEqual(['Luis']);
    expect(history.map((option) => option.name)).toEqual(['Ana', 'Camila Rojas', 'Pedro', 'Vale']);
  });
});
