import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProfileService } from '../../core/profile/profile.service';
import { PersonasGastos } from './gastos';
import type { Contact, Friend, SharedGroupSummary } from './people.models';
import { PeopleService } from './people.service';

// Datos inventados.
const FRIEND: Friend = {
  userId: 'u-bob',
  displayName: 'Roberto',
  birthDay: null,
  birthMonth: null,
  phone: null,
  nickname: 'Tito',
  since: '2026-11-01T12:00:00Z',
  contactId: 'c-bob',
};
const CONTACT: Contact = {
  id: 'c-bob',
  name: 'Roberto P.',
  nickname: 'Tito',
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  phone: null,
  email: null,
  relationship: null,
  notes: null,
  friendUserId: 'u-bob',
};
const SHARED: SharedGroupSummary = {
  id: 'g9',
  name: 'Viaje',
  date: null,
  currency: 'CLP',
  ownerName: 'Ana',
  participantCount: 3,
  totalSpent: '0',
  myBalance: '0',
  youOwe: [],
  remindedAt: null,
  pendingReports: 0,
};

function setup(shared: SharedGroupSummary[] = []) {
  const people = {
    groups: vi.fn(async () => []),
    contacts: vi.fn(async () => [CONTACT]),
    sharedGroups: vi.fn(async () => shared),
    friends: vi.fn(async () => [FRIEND]),
    createGroup: vi.fn(async () => ({ group: { id: 'g1' } })),
  };
  TestBed.configureTestingModule({
    imports: [PersonasGastos],
    providers: [
      provideRouter([]),
      { provide: PeopleService, useValue: people },
      { provide: ProfileService, useValue: { timezone: () => 'America/Santiago' } },
    ],
  });
  const fixture = TestBed.createComponent(PersonasGastos);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { fixture, component: fixture.componentInstance as any, people };
}

describe('PersonasGastos', () => {
  it('al crear el grupo, el amigo va con su nombre real; tu apodo solo se ve en el formulario', async () => {
    const { fixture, component, people } = setup();
    fixture.detectChanges();
    await new Promise((done) => setTimeout(done));
    component.friendChoice = 'u-bob';
    component.addFriend();
    expect(component.pending()[0]).toMatchObject({ name: 'Roberto', label: 'Tito' });
    component.name = 'Asado';
    await component.create();
    expect(people.createGroup).toHaveBeenCalledWith({
      name: 'Asado',
      date: expect.any(String),
      participants: [{ name: 'Roberto', contactId: 'c-bob', friendId: 'u-bob' }],
    });
  });

  it('con grupos compartidos pero sin propios, muestra "Tus grupos" con un texto vacío', async () => {
    const { fixture } = setup([SHARED]);
    fixture.detectChanges();
    await new Promise((done) => setTimeout(done));
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Tus grupos');
    expect(text).toContain('Aún no creas grupos.');
  });
});
