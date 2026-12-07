import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app.js';
import type { AuthUser } from '../../lib/auth/token-verifier.js';
import { ALICE, BOB, bearer, createFakeDeps, testEnv } from '../../test/fakes.js';

let app: FastifyInstance;

beforeEach(async () => {
  app = await buildApp(testEnv, createFakeDeps([ALICE, BOB], () => new Date('2026-11-27T15:00:00Z')).deps);
});

afterEach(async () => {
  await app.close();
});

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';
const call = (user: AuthUser, method: Method, url: string, payload?: object) =>
  app.inject({ method, url: `/api${url}`, headers: bearer(user), ...(payload ? { payload } : {}) });

const overview = async (user: AuthUser) => {
  const res = await call(user, 'GET', '/finance/debts/overview');
  expect(res.statusCode).toBe(200);
  return res.json() as { debts: Record<string, unknown>[]; groups: Record<string, unknown>[] };
};

async function befriend(a: AuthUser, b: AuthUser) {
  const invite = await call(a, 'POST', '/friends/invites');
  expect((await call(b, 'POST', '/friends/accept', { code: invite.json().code })).statusCode).toBe(201);
}

/** Grupo de Alice: ella paga 30.000 entre tres (Camila es contacto, Bob es amigo). */
async function dinner() {
  const contact = (await call(ALICE, 'POST', '/people/contacts', { name: 'Camila Rojas', nickname: 'Cami' })).json();
  const created = await call(ALICE, 'POST', '/people/groups', {
    name: 'Asado sábado',
    date: '2026-11-21',
    participants: [
      { name: 'Camila', contactId: contact.id },
      { name: 'Bob', friendId: BOB.id },
    ],
  });
  expect(created.statusCode).toBe(201);
  const detail = created.json() as { group: { id: string }; participants: { id: string; isMe: boolean }[] };
  const [me, cami, bob] = detail.participants.map((p) => p.id) as [string, string, string];
  const expense = await call(ALICE, 'POST', `/people/groups/${detail.group.id}/expenses`, {
    description: 'Carne',
    date: '2026-11-22',
    payerId: me,
    mode: 'equal',
    amount: '30000',
    participantIds: [me, cami, bob],
  });
  expect(expense.statusCode).toBe(201);
  return { groupId: detail.group.id, me, cami, bob, contactId: contact.id as string };
}

describe('deudas: resumen con gastos compartidos', () => {
  beforeEach(async () => {
    await call(ALICE, 'PATCH', '/me', { displayName: 'Alice' });
    await befriend(ALICE, BOB);
  });

  it('el gasto de un grupo aparece como "me deben" para el dueño, cruzado con su contacto', async () => {
    const { groupId, contactId } = await dinner();
    const { groups } = await overview(ALICE);
    expect(groups).toHaveLength(2);
    expect(groups).toContainEqual(
      expect.objectContaining({
        groupId,
        groupName: 'Asado sábado',
        shared: false,
        direction: 'owed_to_me',
        personName: 'Cami',
        contactId,
        amount: '10000',
        currency: 'CLP',
        status: 'pending',
        pendingClp: '10000',
        date: '2026-11-22',
      }),
    );
    expect(groups).toContainEqual(expect.objectContaining({ personName: 'Bob', direction: 'owed_to_me', amount: '10000' }));
  });

  it('el amigo lo ve como "debo" en el grupo compartido, sin ids de cuenta', async () => {
    const { groupId } = await dinner();
    // Bob le pone apodo a Alice: queda un contacto suyo enlazado y el grupo calza con él.
    expect((await call(BOB, 'PUT', `/friends/${ALICE.id}/nickname`, { nickname: 'Ali' })).statusCode).toBe(200);
    const bobContacts = (await call(BOB, 'GET', '/people/contacts')).json() as { id: string }[];

    const res = await call(BOB, 'GET', '/finance/debts/overview');
    const { groups } = res.json();
    expect(groups).toEqual([
      expect.objectContaining({
        groupId,
        shared: true,
        direction: 'i_owe',
        personName: 'Ali',
        contactId: bobContacts[0]!.id,
        amount: '10000',
        status: 'pending',
      }),
    ]);
    expect(res.body).not.toContain(ALICE.id);
    expect(res.body).not.toContain(BOB.id);
  });

  it('un grupo saldado queda como historial con lo que se pagaron', async () => {
    const { groupId, me, cami, bob } = await dinner();
    for (const fromId of [cami, bob]) {
      const paid = await call(ALICE, 'POST', `/people/groups/${groupId}/settlements`, {
        fromId,
        toId: me,
        amount: '10000',
        date: '2026-11-25',
      });
      expect(paid.statusCode).toBe(201);
    }
    const { groups } = await overview(ALICE);
    expect(groups).toHaveLength(2);
    for (const item of groups) {
      expect(item).toMatchObject({ status: 'settled', direction: 'owed_to_me', amount: '10000', pendingClp: '0', date: '2026-11-25' });
    }
  });

  it('un pago informado sin confirmar no cambia el saldo', async () => {
    const { groupId, me } = await dinner();
    const report = await call(BOB, 'POST', `/people/shared/${groupId}/settlements`, { toId: me, amount: '10000', date: '2026-11-26' });
    expect(report.statusCode).toBe(201);
    const { groups } = await overview(BOB);
    expect(groups).toEqual([expect.objectContaining({ status: 'pending', amount: '10000' })]);
  });

  it('las deudas a mano traen lo pendiente en pesos (USD al dólar observado)', async () => {
    await call(ALICE, 'POST', '/finance/debts', { direction: 'i_owe', personName: 'Pedro', amount: '1000', currency: 'USD', date: '2026-11-01' });
    await call(ALICE, 'POST', '/finance/debts', { direction: 'owed_to_me', personName: 'Ana', amount: '5000', date: '2026-11-01' });
    const { debts } = await overview(ALICE);
    // 10,00 USD × 950 = 9.500 pesos.
    expect(debts).toContainEqual(expect.objectContaining({ personName: 'Pedro', pending: '1000', pendingClp: '9500' }));
    expect(debts).toContainEqual(expect.objectContaining({ personName: 'Ana', pendingClp: '5000' }));
  });

  it('otra persona no ve tus deudas ni tus grupos', async () => {
    await dinner();
    await call(ALICE, 'POST', '/finance/debts', { direction: 'owed_to_me', personName: 'Ana', amount: '5000', date: '2026-11-01' });
    // Bob es amigo, pero solo ve el grupo donde está enlazado y nada de lo anotado a mano por Alice.
    const bob = await overview(BOB);
    expect(bob.debts).toEqual([]);
    expect(bob.groups.every((item) => item.shared === true && item.direction === 'i_owe')).toBe(true);
    expect(JSON.stringify(bob)).not.toContain('Cami');
  });
});
