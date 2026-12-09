import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProfileService } from '../../core/profile/profile.service';
import { PersonasGrupo } from './grupo';
import type { Contact, Expense, Friend, GroupDetail, Participant } from './people.models';
import { PeopleService } from './people.service';

// Datos inventados.
const participant = (data: Partial<Participant>): Participant => ({
  id: 'p-me',
  groupId: 'g1',
  name: 'Ana',
  contactId: null,
  isMe: false,
  linkedUserId: null,
  remindedAt: null,
  position: 0,
  ...data,
});

const EXPENSE: Expense = {
  id: 'e1',
  groupId: 'g1',
  description: 'Pizza',
  date: '2026-12-01',
  payerId: 'p-me',
  mode: 'equal',
  subtotal: '20000',
  tipPercent: 0,
  tip: '0',
  total: '20000',
  items: [],
  shares: [
    { participantId: 'p-me', consumption: '10000', tip: '0' },
    { participantId: 'p-bob', consumption: '10000', tip: '0' },
  ],
};

const detail = (data: Partial<GroupDetail> = {}): GroupDetail => ({
  group: { id: 'g1', name: 'Once', date: null, currency: 'CLP', shareToken: null },
  participants: [
    participant({ id: 'p-me', name: 'Ana', isMe: true }),
    participant({ id: 'p-bob', name: 'Roberto', linkedUserId: 'u-bob', position: 1 }),
    participant({ id: 'p-cata', name: 'Catalina', contactId: 'c-cata', position: 2 }),
  ],
  expenses: [EXPENSE],
  settlements: [],
  totalSpent: '20000',
  balances: [],
  transfers: [{ fromId: 'p-bob', toId: 'p-me', amount: '10000' }],
  ...data,
});

const friend = (data: Partial<Friend>): Friend => ({
  userId: 'u-bob',
  displayName: 'Roberto',
  birthDay: null,
  birthMonth: null,
  phone: null,
  nickname: 'Tito',
  since: '2026-11-01T12:00:00Z',
  contactId: null,
  ...data,
});

const contact = (data: Partial<Contact>): Contact => ({
  id: 'c-cata',
  name: 'Catalina',
  nickname: 'Cata',
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  phone: null,
  email: null,
  relationship: null,
  notes: null,
  friendUserId: null,
  ...data,
});

function setup(options: { group?: GroupDetail; friends?: Friend[]; contacts?: Contact[] } = {}) {
  const people = {
    group: vi.fn(async () => options.group ?? detail()),
    contacts: vi.fn(async () => options.contacts ?? []),
    friends: vi.fn(async () => options.friends ?? []),
    addParticipant: vi.fn(async () => ({})),
    linkParticipant: vi.fn(async () => ({})),
    deleteExpense: vi.fn(async () => undefined),
    createSettlement: vi.fn(async () => ({})),
    confirmSettlement: vi.fn(async () => ({})),
    deleteSettlement: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    imports: [PersonasGrupo],
    providers: [
      provideRouter([]),
      { provide: PeopleService, useValue: people },
      { provide: ProfileService, useValue: { timezone: () => 'America/Santiago' } },
    ],
  });
  const fixture = TestBed.createComponent(PersonasGrupo);
  fixture.componentRef.setInput('id', 'g1');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const component = fixture.componentInstance as any;
  return { fixture, component, people };
}

async function ready(fixture: ReturnType<typeof setup>['fixture']) {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('PersonasGrupo', () => {
  it('agrega a un amigo con su nombre real, nunca con tu apodo, y lo muestra con tu apodo solo a ti', async () => {
    const { fixture, component, people } = setup({
      group: detail({ participants: [participant({ id: 'p-me', isMe: true })] }),
      friends: [friend({})],
    });
    await ready(fixture);
    component.friendChoice = 'u-bob';
    await component.addParticipant();
    expect(people.addParticipant).toHaveBeenCalledWith('g1', { name: 'Roberto', contactId: null, friendId: 'u-bob' });
  });

  it('un contacto (no amigo) se guarda con su nombre, no con el apodo', async () => {
    const { fixture, component, people } = setup({
      group: detail({ participants: [participant({ id: 'p-me', isMe: true })] }),
      contacts: [contact({})],
    });
    await ready(fixture);
    component.contactChoice = 'c-cata';
    await component.addParticipant();
    expect(people.addParticipant).toHaveBeenCalledWith('g1', { name: 'Catalina', contactId: 'c-cata', friendId: null });
  });

  it('en tu vista, el amigo enlazado aparece con tu apodo', async () => {
    const { fixture, component } = setup({ friends: [friend({})] });
    await ready(fixture);
    expect(component.name('p-bob')).toBe('Tito');
    expect(component.name('p-cata')).toBe('Catalina');
  });

  it('si el contacto del amigo ya está en el grupo, lo enlaza en vez de duplicarlo', async () => {
    const { fixture, component, people } = setup({
      friends: [friend({ userId: 'u-cata', displayName: 'Catalina R.', nickname: null, contactId: 'c-cata' })],
      contacts: [contact({ friendUserId: 'u-cata' })],
    });
    await ready(fixture);
    component.friendChoice = 'u-cata';
    await component.addParticipant();
    expect(people.addParticipant).not.toHaveBeenCalled();
    expect(people.linkParticipant).toHaveBeenCalledWith('g1', 'p-cata', 'u-cata');
  });

  it('"Enlazar" nunca manda un enlace vacío; quitarlo es un botón aparte', async () => {
    const { fixture, component, people } = setup({ friends: [friend({ userId: 'u-x', displayName: 'Xime', nickname: null })] });
    await ready(fixture);
    component.linkParticipantId = 'p-cata';
    await component.linkFriend();
    expect(people.linkParticipant).not.toHaveBeenCalled();

    component.linkParticipantId = 'p-bob';
    await component.unlinkFriend();
    expect(people.linkParticipant).toHaveBeenCalledWith('g1', 'p-bob', null);
  });

  it('si el amigo ya avisó el pago, la fila muestra confirmar/rechazar y no "Registrar pago"', async () => {
    const { fixture } = setup({
      friends: [friend({})],
      group: detail({
        settlements: [
          { id: 's1', fromId: 'p-bob', toId: 'p-me', amount: '10000', date: '2026-12-02', confirmed: false, reportedBy: 'u-bob' },
        ],
      }),
    });
    await ready(fixture);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Tito avisó que te pagó');
    expect(text).not.toContain('Registrar pago');
    // No se repite arriba como aviso suelto.
    expect((fixture.nativeElement as HTMLElement).querySelector('[aria-label="Pagos por confirmar"]')).toBeNull();
  });

  it('"Registrar pago" permite un pago parcial con fecha', async () => {
    const { fixture, component, people } = setup();
    await ready(fixture);
    const transfer = { fromId: 'p-bob', toId: 'p-me', amount: '10000' };
    component.startSettle(transfer);
    expect(component.settleDraft.amount).toBe('10.000');
    component.settleDraft = { amount: '4.000', date: '2026-12-03' };
    await component.settle(transfer);
    expect(people.createSettlement).toHaveBeenCalledWith('g1', { fromId: 'p-bob', toId: 'p-me', amount: '4000', date: '2026-12-03' });
    expect(component.settling()).toBeNull();
  });

  it('eliminar el gasto que se está editando cierra el formulario', async () => {
    const { fixture, component } = setup();
    await ready(fixture);
    component.openEditExpense(EXPENSE);
    expect(component.expenseFormOpen()).toBe(true);
    await component.deleteExpense(EXPENSE);
    expect(component.expenseFormOpen()).toBe(false);
    expect(component.editingExpenseId()).toBeNull();
  });

  it('no muestra "listo" si la acción salió pero no se pudo recargar el grupo', async () => {
    const { fixture, component, people } = setup();
    await ready(fixture);
    people.group.mockRejectedValueOnce(new Error('sin red'));
    await component.confirmSettlement('s1');
    expect(component.status()?.kind).toBe('error');
  });

  it('pide confirmar antes de quitar a un amigo enlazado', async () => {
    const { fixture, component } = setup({
      group: detail({
        expenses: [],
        transfers: [],
        participants: [participant({ id: 'p-me', isMe: true }), participant({ id: 'p-bob', linkedUserId: 'u-bob', name: 'Roberto' })],
      }),
    });
    await ready(fixture);
    expect(component.inUse().has('p-bob')).toBe(false);
    component.askRemoveParticipant(component.participantsById().get('p-bob'));
    expect(component.confirmRemoveId()).toBe('p-bob');
  });

  it('el ✕ queda deshabilitado para quien tiene gastos en el grupo', async () => {
    const { fixture, component } = setup();
    await ready(fixture);
    expect(component.inUse().has('p-bob')).toBe(true);
    expect(component.inUse().has('p-cata')).toBe(false);
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[title="Tiene gastos o pagos en el grupo"]');
    expect(button?.disabled).toBe(true);
  });

  it('la vista previa se recalcula solo si cambia el borrador', async () => {
    const { fixture, component } = setup();
    await ready(fixture);
    component.openNewExpense();
    component.draft.description = 'Once';
    component.draft.amount = '9.000';
    const first = component.preview();
    expect(component.preview()).toBe(first);
    component.draft.amount = '12.000';
    expect(component.preview()).not.toBe(first);
    expect(component.preview().result.total).toBe(12000n);
  });
});
