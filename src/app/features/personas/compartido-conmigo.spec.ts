import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProfileService } from '../../core/profile/profile.service';
import { PersonasCompartidoConmigo } from './compartido-conmigo';
import type { SharedGroupDetail } from './people.models';
import { PeopleService } from './people.service';

// Datos inventados.
const detail = (data: Partial<SharedGroupDetail> = {}): SharedGroupDetail => ({
  group: { id: 'g1', name: 'Once', date: null, currency: 'CLP' },
  ownerName: 'Ana',
  youId: 'p-bob',
  // 02:30 UTC del 5 de diciembre = 4 de diciembre en Santiago.
  remindedAt: '2026-12-05T02:30:00Z',
  participants: [
    { id: 'p-ana', name: 'Ana', isOwner: true },
    { id: 'p-bob', name: 'Roberto', isOwner: false },
  ],
  expenses: [],
  settlements: [],
  totalSpent: '20000',
  balances: [],
  transfers: [{ fromId: 'p-bob', toId: 'p-ana', amount: '10000' }],
  ...data,
});

function setup(group: SharedGroupDetail) {
  const people = {
    sharedGroup: vi.fn(async () => group),
    reportPayment: vi.fn(async () => ({})),
    withdrawPayment: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    imports: [PersonasCompartidoConmigo],
    providers: [
      provideRouter([]),
      { provide: PeopleService, useValue: people },
      { provide: ProfileService, useValue: { timezone: () => 'America/Santiago' } },
    ],
  });
  const fixture = TestBed.createComponent(PersonasCompartidoConmigo);
  fixture.componentRef.setInput('id', 'g1');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { fixture, component: fixture.componentInstance as any, people };
}

async function ready(fixture: ReturnType<typeof setup>['fixture']) {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('PersonasCompartidoConmigo', () => {
  it('si ya avisaste el pago, no ofrece avisarlo de nuevo', async () => {
    const { fixture } = setup(
      detail({
        settlements: [{ id: 's1', fromId: 'p-bob', toId: 'p-ana', amount: '10000', date: '2026-12-04', confirmed: false, reportedByYou: true }],
      }),
    );
    await ready(fixture);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Ya avisaste que pagaste');
    expect(text).toContain('falta que Ana lo confirme');
    expect(text).not.toContain('Ya le pagué');
  });

  it('sin aviso pendiente, muestra "Ya le pagué"', async () => {
    const { fixture } = setup(detail());
    await ready(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ya le pagué');
  });

  it('la fecha del recordatorio va en tu zona horaria, no en UTC', async () => {
    const { fixture, component } = setup(detail());
    await ready(fixture);
    expect(component.localDay('2026-12-05T02:30:00Z')).toBe('2026-12-04');
  });

  it('no muestra "listo" si el aviso salió pero no se pudo recargar', async () => {
    const { fixture, component, people } = setup(detail());
    await ready(fixture);
    people.sharedGroup.mockRejectedValueOnce(new Error('sin red'));
    component.startPayment({ fromId: 'p-bob', toId: 'p-ana', amount: '10000' });
    await component.report();
    expect(people.reportPayment).toHaveBeenCalled();
    expect(component.status()?.kind).toBe('error');
  });
});
