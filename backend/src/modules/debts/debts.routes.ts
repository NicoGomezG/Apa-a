import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest, notFound } from '../../lib/errors.js';
import { convertToClp, type ExchangeRates } from '../../lib/exchange-rates.js';
import { day, optionalText, positiveMoney } from '../../lib/schemas.js';
import { currentUser } from '../../plugins/auth.js';
import type { AuditAction, AuditRepository } from '../audit/audit.repository.js';
import { toJson } from '../finance/finance.routes.js';
import { SUPPORTED_CURRENCIES } from '../finance/finance.types.js';
import type { PeopleRepository } from '../people/people.repository.js';
import { groupDebts } from './debts.groups.js';
import { installmentSchedule, MAX_INSTALLMENTS, MIN_INSTALLMENTS } from './debts.math.js';
import { DEBT_DIRECTIONS, type DebtRecord, type DebtsRepository } from './debts.repository.js';

export interface DebtsRoutesDeps {
  debts: DebtsRepository;
  people: PeopleRepository;
  audit: AuditRepository;
  /** Para sumar todo en pesos. */
  rates: ExchangeRates;
}

const idParams = z.object({ id: z.uuid() });
const paymentParams = z.object({ id: z.uuid(), paymentId: z.uuid() });

const createBody = z.object({
  direction: z.enum(DEBT_DIRECTIONS),
  contactId: z.uuid().nullable().optional(),
  personName: optionalText(80),
  description: optionalText(200),
  amount: positiveMoney,
  currency: z.enum(SUPPORTED_CURRENCIES).default('CLP'),
  date: day,
  /** Plan en cuotas mensuales: ambos o ninguno (null en ambos lo quita). */
  installments: z.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS).nullable().optional(),
  firstDueDate: day.nullable().optional(),
  /** Solo al crear: cuotas que ya se pagaron (se anotan como un abono por cuota, en su vencimiento). */
  paidInstallments: z.number().int().min(0).max(MAX_INSTALLMENTS - 1).optional(),
});
const updateBody = createBody
  .omit({ direction: true, currency: true, paidInstallments: true })
  .strict()
  .partial()
  .refine((value) => Object.values(value).some((item) => item !== undefined), 'Sin cambios');
const paymentBody = z.object({ amount: positiveMoney, date: day });

/** Saldo y estado de una deuda a partir de sus abonos. */
export function debtView(debt: DebtRecord) {
  const paid = debt.payments.reduce((sum, payment) => sum + payment.amount, 0n);
  const pending = debt.amount - paid > 0n ? debt.amount - paid : 0n;
  const lastPayment = debt.payments.at(-1) ?? null;
  return {
    ...debt,
    /** Cuotas con lo que cubre cada una (null si no hay plan). */
    schedule:
      debt.installments && debt.firstDueDate ? installmentSchedule(debt.amount, debt.installments, debt.firstDueDate, paid) : null,
    paid,
    pending,
    status: pending === 0n ? ('paid' as const) : ('pending' as const),
    lastPaymentDate: lastPayment?.date ?? null,
    /** Fecha del abono que dejó la deuda en cero. */
    paidAt: pending === 0n ? (lastPayment?.date ?? null) : null,
  };
}

type Plan = { installments: number | null; firstDueDate: string | null };

/** Valida un plan de cuotas contra el monto y la fecha de la deuda. */
function checkPlan(plan: Plan, amount: bigint, date: string): void {
  if ((plan.installments === null) !== (plan.firstDueDate === null)) {
    throw badRequest('Indica cuántas cuotas y cuándo vence la primera');
  }
  if (plan.installments === null || plan.firstDueDate === null) return;
  if (plan.firstDueDate < date) throw badRequest('La primera cuota no puede vencer antes de la deuda');
  if (amount < BigInt(plan.installments)) throw badRequest('El monto es muy chico para tantas cuotas');
}

/** Deudas: quién te debe y a quién le debes, con abonos. */
export const debtsRoutes: FastifyPluginAsyncZod<DebtsRoutesDeps> = async (app, deps) => {
  app.addHook('onRequest', app.authenticate);

  const audit = (userId: string, action: AuditAction, entityType: string, entityId: string) =>
    deps.audit.record({ userId, action, entityType, entityId });

  const requireDebt = async (userId: string, id: string) => {
    const debt = await deps.debts.find(userId, id);
    if (!debt) throw notFound('No encontramos esa deuda');
    return debt;
  };

  /** Nombre a guardar: el escrito o, si no hay, el del contacto (que debe ser propio). */
  const resolvePerson = async (userId: string, contactId: string | null | undefined, personName: string | null | undefined) => {
    if (contactId) {
      const contact = await deps.people.findContact(userId, contactId);
      if (!contact) throw notFound('No encontramos ese contacto');
      return personName ?? contact.name;
    }
    return personName ?? null;
  };

  app.get('/', async (request) => {
    const user = currentUser(request);
    return toJson((await deps.debts.list(user.id)).map(debtView));
  });

  /**
   * Deudas a mano + las que salen de los gastos compartidos (propios y de amigos), con lo
   * pendiente en pesos para sumar. Si no hay tipo de cambio, `pendingClp` queda null.
   */
  app.get('/overview', async (request) => {
    const user = currentUser(request);
    const [debts, own, shared, contacts] = await Promise.all([
      deps.debts.list(user.id),
      deps.people.listGroups(user.id),
      deps.people.listSharedGroups(user.id),
      deps.people.listContacts(user.id),
    ]);
    const rates = new Map<string, Awaited<ReturnType<ExchangeRates['toClp']>>>();
    const toClp = async (amount: bigint, currency: string): Promise<bigint | null> => {
      if (currency === 'CLP') return amount;
      if (!rates.has(currency)) rates.set(currency, await deps.rates.toClp(currency));
      const rate = rates.get(currency);
      return rate ? convertToClp(amount, currency, rate) : null;
    };
    const manual = await Promise.all(
      debts.map(async (debt) => {
        const view = debtView(debt);
        return { ...view, pendingClp: await toClp(view.pending, debt.currency) };
      }),
    );
    const groups = await Promise.all(
      groupDebts(user.id, own, shared, contacts).map(async (item) => ({
        ...item,
        pendingClp: item.status === 'pending' ? await toClp(item.amount, item.currency) : 0n,
      })),
    );
    return toJson({ debts: manual, groups });
  });

  app.post('/', { schema: { body: createBody } }, async (request, reply) => {
    const user = currentUser(request);
    const { contactId, personName, description, installments, firstDueDate, paidInstallments = 0, ...rest } = request.body;
    const name = await resolvePerson(user.id, contactId, personName);
    if (!name) throw badRequest('Indica quién es la persona');
    const plan = { installments: installments ?? null, firstDueDate: firstDueDate ?? null };
    checkPlan(plan, rest.amount, rest.date);
    if (paidInstallments > 0 && (plan.installments === null || paidInstallments >= plan.installments)) {
      throw badRequest('Las cuotas pagadas tienen que ser menos que el total de cuotas');
    }
    const paidQuotas =
      paidInstallments > 0 && plan.installments !== null && plan.firstDueDate !== null
        ? installmentSchedule(rest.amount, plan.installments, plan.firstDueDate, 0n)
            .slice(0, paidInstallments)
            .map((quota) => ({ amount: quota.amount, date: quota.dueDate }))
        : [];
    const debt = await deps.debts.create(
      user.id,
      { ...rest, ...plan, contactId: contactId ?? null, personName: name, description: description ?? null },
      paidQuotas,
    );
    await audit(user.id, 'finance.debt.created', 'debt', debt.id);
    return reply.status(201).send(toJson(debtView(debt)));
  });

  app.patch('/:id', { schema: { params: idParams, body: updateBody } }, async (request) => {
    const user = currentUser(request);
    const debt = await requireDebt(user.id, request.params.id);
    const { contactId, personName, amount, date, description, installments, firstDueDate } = request.body;

    const changes: Parameters<DebtsRepository['update']>[2] = {};
    if (contactId !== undefined) changes.contactId = contactId;
    // Con contacto (nuevo o el que ya tenía), el nombre puede venir vacío: se usa el del contacto.
    const linkedContact = contactId !== undefined ? contactId : debt.contactId;
    if (contactId || (personName !== undefined && linkedContact)) {
      changes.personName = (await resolvePerson(user.id, linkedContact, personName)) ?? debt.personName;
    } else if (personName !== undefined) {
      if (personName === null) throw badRequest('Indica quién es la persona');
      changes.personName = personName;
    }
    if (description !== undefined) changes.description = description;
    if (date !== undefined) {
      if (debt.payments.some((payment) => payment.date < date)) {
        throw badRequest('Hay abonos anteriores a esa fecha');
      }
      changes.date = date;
    }
    if (amount !== undefined) {
      if (amount < debtView(debt).paid) throw badRequest('El monto no puede ser menor que lo ya abonado');
      changes.amount = amount;
    }

    if (installments !== undefined || firstDueDate !== undefined) {
      // Quitar el plan: basta con installments = null.
      changes.installments = installments === undefined ? debt.installments : installments;
      changes.firstDueDate = changes.installments === null ? null : firstDueDate === undefined ? debt.firstDueDate : firstDueDate;
    }
    checkPlan(
      {
        installments: changes.installments !== undefined ? changes.installments : debt.installments,
        firstDueDate: changes.firstDueDate !== undefined ? changes.firstDueDate : debt.firstDueDate,
      },
      changes.amount ?? debt.amount,
      changes.date ?? debt.date,
    );

    const updated = await deps.debts.update(user.id, debt.id, changes);
    if (!updated) throw notFound('No encontramos esa deuda');
    // Solo los nombres de los campos: nunca montos ni nombres de personas.
    await deps.audit.record({
      userId: user.id,
      action: 'finance.debt.updated',
      entityType: 'debt',
      entityId: debt.id,
      metadata: { fields: Object.keys(changes).sort() },
    });
    return toJson(debtView(updated));
  });

  app.delete('/:id', { schema: { params: idParams } }, async (request, reply) => {
    const user = currentUser(request);
    if (!(await deps.debts.delete(user.id, request.params.id))) throw notFound('No encontramos esa deuda');
    await audit(user.id, 'finance.debt.deleted', 'debt', request.params.id);
    return reply.status(204).send();
  });

  // --- Abonos -----------------------------------------------------------------------
  app.post('/:id/payments', { schema: { params: idParams, body: paymentBody } }, async (request, reply) => {
    const user = currentUser(request);
    const debt = await requireDebt(user.id, request.params.id);
    const { amount, date } = request.body;
    const { pending } = debtView(debt);
    if (pending === 0n) throw badRequest('Esta deuda ya está pagada');
    if (amount > pending) throw badRequest('El abono es mayor que lo que queda por pagar');
    if (date < debt.date) throw badRequest('El abono no puede ser anterior a la deuda');
    const payment = await deps.debts.addPayment(user.id, debt.id, { amount, date });
    await audit(user.id, 'finance.debt.payment.created', 'debt_payment', payment.id);
    const updated = await requireDebt(user.id, debt.id);
    return reply.status(201).send(toJson(debtView(updated)));
  });

  app.delete('/:id/payments/:paymentId', { schema: { params: paymentParams } }, async (request) => {
    const user = currentUser(request);
    await requireDebt(user.id, request.params.id);
    if (!(await deps.debts.deletePayment(user.id, request.params.id, request.params.paymentId))) {
      throw notFound('No encontramos ese abono');
    }
    await audit(user.id, 'finance.debt.payment.deleted', 'debt_payment', request.params.paymentId);
    return toJson(debtView(await requireDebt(user.id, request.params.id)));
  });
};
