import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import type { AuthUser } from '../../lib/auth/token-verifier.js';
import { DELETE_CONFIRMATION } from '../account/account.routes.js';
import { ALICE, BOB, bearer, createFakeDeps, testEnv } from '../../test/fakes.js';

let app: FastifyInstance;
let fakes: ReturnType<typeof createFakeDeps>;

beforeEach(async () => {
  fakes = createFakeDeps([ALICE, BOB], () => new Date('2026-11-27T15:00:00Z'));
  app = await buildApp(testEnv, fakes.deps);
});

afterEach(async () => {
  await app.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const call = (user: AuthUser, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/api/finance/debts${url}`, headers: bearer(user), ...(payload ? { payload } : {}) });

const lend = (user: AuthUser, payload: object = {}) =>
  call(user, 'POST', '', {
    direction: 'owed_to_me',
    personName: 'Pedro',
    description: 'Entradas del concierto',
    amount: '45000',
    date: '2026-10-01',
    ...payload,
  });

describe('deudas', () => {
  it('registra quién te debe y a quién le debes, con saldo y estado', async () => {
    const owed = await lend(ALICE);
    expect(owed.statusCode).toBe(201);
    expect(owed.json()).toMatchObject({
      direction: 'owed_to_me',
      personName: 'Pedro',
      description: 'Entradas del concierto',
      amount: '45000',
      currency: 'CLP',
      date: '2026-10-01',
      paid: '0',
      pending: '45000',
      status: 'pending',
      lastPaymentDate: null,
      paidAt: null,
    });

    const mine = await call(ALICE, 'POST', '', { direction: 'i_owe', personName: 'Mamá', amount: '100000', date: '2026-11-10' });
    expect(mine.statusCode).toBe(201);
    const list = (await call(ALICE, 'GET', '')).json();
    expect(list.map((debt: { direction: string }) => debt.direction)).toEqual(['i_owe', 'owed_to_me']);
  });

  it('abonos: bajan el saldo, no pueden pasarse y al llegar a cero queda pagada con su fecha', async () => {
    const { id } = (await lend(ALICE)).json();
    const first = await call(ALICE, 'POST', `/${id}/payments`, { amount: '20000', date: '2026-10-15' });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ paid: '20000', pending: '25000', status: 'pending', lastPaymentDate: '2026-10-15' });

    expect((await call(ALICE, 'POST', `/${id}/payments`, { amount: '25001', date: '2026-11-01' })).statusCode).toBe(400);
    expect((await call(ALICE, 'POST', `/${id}/payments`, { amount: '1000', date: '2026-09-30' })).statusCode).toBe(400);

    const last = await call(ALICE, 'POST', `/${id}/payments`, { amount: '25000', date: '2026-11-20' });
    expect(last.json()).toMatchObject({ pending: '0', status: 'paid', paidAt: '2026-11-20' });
    expect((await call(ALICE, 'POST', `/${id}/payments`, { amount: '1', date: '2026-11-21' })).statusCode).toBe(400);

    // Borrar un abono la reabre.
    const paymentId = last.json().payments.at(-1).id;
    const reopened = await call(ALICE, 'DELETE', `/${id}/payments/${paymentId}`);
    expect(reopened.statusCode).toBe(200);
    expect(reopened.json()).toMatchObject({ pending: '25000', status: 'pending', paidAt: null });
  });

  it('en cuotas: arma el calendario y los abonos van cubriendo las cuotas', async () => {
    const created = await lend(ALICE, { amount: '90000', installments: 3, firstDueDate: '2026-11-05' });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ installments: 3, firstDueDate: '2026-11-05' });
    expect(created.json().schedule).toEqual([
      { number: 1, dueDate: '2026-11-05', amount: '30000', paid: '0' },
      { number: 2, dueDate: '2026-12-05', amount: '30000', paid: '0' },
      { number: 3, dueDate: '2027-01-05', amount: '30000', paid: '0' },
    ]);
    const { id } = created.json();

    const paid = await call(ALICE, 'POST', `/${id}/payments`, { amount: '40000', date: '2026-11-05' });
    expect(paid.json().schedule.map((item: { paid: string }) => item.paid)).toEqual(['30000', '10000', '0']);

    // Cambiar el monto recalcula las cuotas.
    const bigger = await call(ALICE, 'PATCH', `/${id}`, { amount: '120000' });
    expect(bigger.json().schedule.map((item: { amount: string }) => item.amount)).toEqual(['40000', '40000', '40000']);

    // Quitar el plan: queda como deuda con abonos libres.
    const plain = await call(ALICE, 'PATCH', `/${id}`, { installments: null });
    expect(plain.statusCode).toBe(200);
    expect(plain.json()).toMatchObject({ installments: null, firstDueDate: null, schedule: null, pending: '80000' });

    // Ponerlo de nuevo en una deuda que no lo tenía.
    const again = await call(ALICE, 'PATCH', `/${id}`, { installments: 4, firstDueDate: '2026-12-01' });
    expect(again.json().schedule).toHaveLength(4);
  });

  it('en cuotas: se puede partir con cuotas ya pagadas (un abono por cuota, en su vencimiento)', async () => {
    const created = await lend(ALICE, { amount: '120000', installments: 4, firstDueDate: '2026-10-10', paidInstallments: 2 });
    expect(created.statusCode).toBe(201);
    const debt = created.json();
    expect(debt.payments.map((p: { amount: string; date: string }) => [p.amount, p.date])).toEqual([
      ['30000', '2026-10-10'],
      ['30000', '2026-11-10'],
    ]);
    expect(debt).toMatchObject({ paid: '60000', pending: '60000', lastPaymentDate: '2026-11-10' });
    expect(debt.schedule.map((item: { paid: string }) => item.paid)).toEqual(['30000', '30000', '0', '0']);

    // Sin plan, o con todas las cuotas pagadas, no corre.
    expect((await lend(ALICE, { paidInstallments: 1 })).statusCode).toBe(400);
    expect((await lend(ALICE, { installments: 3, firstDueDate: '2026-10-10', paidInstallments: 3 })).statusCode).toBe(400);
    // Solo al crear.
    expect((await call(ALICE, 'PATCH', `/${debt.id}`, { paidInstallments: 1 })).statusCode).toBe(400);
  });

  it('valida el plan de cuotas', async () => {
    expect((await lend(ALICE, { installments: 3 })).statusCode).toBe(400);
    expect((await lend(ALICE, { firstDueDate: '2026-11-01' })).statusCode).toBe(400);
    expect((await lend(ALICE, { installments: 1, firstDueDate: '2026-11-01' })).statusCode).toBe(400);
    expect((await lend(ALICE, { installments: 61, firstDueDate: '2026-11-01' })).statusCode).toBe(400);
    expect((await lend(ALICE, { installments: 3, firstDueDate: '2026-09-30' })).statusCode).toBe(400);
    expect((await lend(ALICE, { amount: '2', installments: 3, firstDueDate: '2026-11-01' })).statusCode).toBe(400);

    const { id } = (await lend(ALICE, { installments: 3, firstDueDate: '2026-11-01' })).json();
    // La deuda no puede empezar después de la primera cuota.
    expect((await call(ALICE, 'PATCH', `/${id}`, { date: '2026-11-02' })).statusCode).toBe(400);
    expect((await call(ALICE, 'PATCH', `/${id}`, { firstDueDate: null })).statusCode).toBe(400);
  });

  it('valida los datos', async () => {
    expect((await lend(ALICE, { personName: '' })).statusCode).toBe(400);
    expect((await lend(ALICE, { amount: '0' })).statusCode).toBe(400);
    expect((await lend(ALICE, { amount: 10.5 })).statusCode).toBe(400);
    expect((await lend(ALICE, { direction: 'regalo' })).statusCode).toBe(400);
    expect((await lend(ALICE, { date: '2026-02-30' })).statusCode).toBe(400);

    const { id } = (await lend(ALICE)).json();
    await call(ALICE, 'POST', `/${id}/payments`, { amount: '20000', date: '2026-10-15' });
    expect((await call(ALICE, 'PATCH', `/${id}`, { amount: '19999' })).statusCode).toBe(400);
    expect((await call(ALICE, 'PATCH', `/${id}`, { date: '2026-10-20' })).statusCode).toBe(400);
    const edited = await call(ALICE, 'PATCH', `/${id}`, { amount: '50000', description: null });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ amount: '50000', pending: '30000', description: null });
  });

  it('usa un contacto propio (su nombre si no escribes otro) y lo suelta si se borra', async () => {
    const contact = (await app.inject({
      method: 'POST',
      url: '/api/people/contacts',
      headers: bearer(ALICE),
      payload: { name: 'Pedro Soto' },
    })).json();
    const debt = await lend(ALICE, { contactId: contact.id, personName: '' });
    expect(debt.json()).toMatchObject({ contactId: contact.id, personName: 'Pedro Soto' });

    // El contacto de otra persona no sirve.
    const bobContact = (await app.inject({
      method: 'POST',
      url: '/api/people/contacts',
      headers: bearer(BOB),
      payload: { name: 'Ajeno' },
    })).json();
    expect((await lend(ALICE, { contactId: bobContact.id })).statusCode).toBe(404);

    await app.inject({ method: 'DELETE', url: `/api/people/contacts/${contact.id}`, headers: bearer(ALICE) });
    const [after] = (await call(ALICE, 'GET', '')).json();
    expect(after).toMatchObject({ contactId: null, personName: 'Pedro Soto' });
  });

  it('editar una deuda con contacto no exige escribir el nombre', async () => {
    const contact = (await app.inject({
      method: 'POST',
      url: '/api/people/contacts',
      headers: bearer(ALICE),
      payload: { name: 'Pedro Soto' },
    })).json();
    const { id } = (await lend(ALICE, { contactId: contact.id, personName: null })).json();

    // Lo que manda el formulario al editar: el contacto y personName null.
    const edited = await call(ALICE, 'PATCH', `/${id}`, { contactId: contact.id, personName: null, amount: '50000' });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ contactId: contact.id, personName: 'Pedro Soto', amount: '50000' });

    // Solo el nombre en null: usa el del contacto que ya tenía.
    const onlyName = await call(ALICE, 'PATCH', `/${id}`, { personName: null });
    expect(onlyName.statusCode).toBe(200);
    expect(onlyName.json()).toMatchObject({ personName: 'Pedro Soto' });

    // Sin contacto, el nombre sigue siendo obligatorio.
    expect((await call(ALICE, 'PATCH', `/${id}`, { contactId: null, personName: null })).statusCode).toBe(400);
    const plain = (await lend(ALICE)).json();
    expect((await call(ALICE, 'PATCH', `/${plain.id}`, { personName: null })).statusCode).toBe(400);
  });

  it('B no ve, edita, abona ni borra las deudas de A', async () => {
    const { id } = (await lend(ALICE)).json();
    expect((await call(BOB, 'GET', '')).json()).toEqual([]);
    expect((await call(BOB, 'PATCH', `/${id}`, { amount: '1' })).statusCode).toBe(404);
    expect((await call(BOB, 'POST', `/${id}/payments`, { amount: '1', date: '2026-11-01' })).statusCode).toBe(404);
    expect((await call(BOB, 'DELETE', `/${id}`)).statusCode).toBe(404);
    const payment = (await call(ALICE, 'POST', `/${id}/payments`, { amount: '1000', date: '2026-11-01' })).json().payments[0];
    expect((await call(BOB, 'DELETE', `/${id}/payments/${payment.id}`)).statusCode).toBe(404);
    expect((await call(ALICE, 'GET', '')).json()[0].pending).toBe('44000');
  });

  it('la bitácora no guarda montos, nombres ni motivos', async () => {
    const { id } = (await lend(ALICE)).json();
    await call(ALICE, 'POST', `/${id}/payments`, { amount: '12345', date: '2026-11-01' });
    await call(ALICE, 'PATCH', `/${id}`, { personName: 'Pedro Pérez' });
    const raw = JSON.stringify(fakes.auditLog);
    for (const secret of ['45000', '12345', 'Pedro', 'concierto']) expect(raw).not.toContain(secret);
    expect(fakes.auditLog.find((entry) => entry.action === 'finance.debt.updated')?.metadata).toEqual({ fields: ['personName'] });
  });

  it('se exportan y se borran con la cuenta', async () => {
    await lend(ALICE);
    await lend(BOB);
    const exported = (await app.inject({ method: 'GET', url: '/api/me/export', headers: bearer(ALICE) })).json();
    expect(exported.finance.debts).toHaveLength(1);
    expect(exported.finance.debts[0]).toMatchObject({ personName: 'Pedro', amount: '45000' });

    const deleted = await app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: bearer(ALICE),
      payload: { confirmation: DELETE_CONFIRMATION },
    });
    expect(deleted.statusCode).toBe(204);
    expect(fakes.debts.debts).toHaveLength(1);
    expect((await call(BOB, 'GET', '')).json()).toHaveLength(1);
  });
});
