// Deudas que salen de los gastos compartidos. No se guardan: se calculan desde los saldos de
// cada grupo (`groupView`), así un gasto o un pago nuevo en el grupo se ve al tiro en Deudas.
// Nunca se exponen ids de cuenta (linkedUserId, ownerId): solo el contacto propio que calza.

import type { ContactRecord, GroupDetail, SharedGroup } from '../people/people.types.js';
import { groupView } from '../people/people.routes.js';
import type { DebtDirection } from './debts.repository.js';

export interface GroupDebt {
  /** `<grupo>:<participante>:<sentido>:<estado>`: único en la lista. */
  key: string;
  groupId: string;
  groupName: string;
  groupDate: string | null;
  /** true = grupo de otra persona donde te enlazaron como amigo (se abre en /personas/compartidos). */
  shared: boolean;
  direction: DebtDirection;
  personName: string;
  /** Tu contacto, si la persona calza con uno (por contacto o por amistad). */
  contactId: string | null;
  /** Pendiente: lo que falta según el grupo. Saldado: lo que se pagó entre ustedes en el grupo. */
  amount: bigint;
  currency: string;
  status: 'pending' | 'settled';
  /** Pendiente: último gasto del grupo. Saldado: último pago entre ustedes. */
  date: string | null;
}

interface Participant {
  id: string;
  name: string;
  contactId: string | null;
}

function lastDate(dates: (string | null | undefined)[]): string | null {
  return dates.reduce<string | null>((max, date) => (date && (!max || date > max) ? date : max), null);
}

/** Lo que debes y te deben en un grupo, más el historial si ya quedó saldado. */
function fromGroup(detail: GroupDetail, youId: string, shared: boolean, people: Map<string, Participant>): GroupDebt[] {
  const view = groupView(detail);
  const base = {
    groupId: detail.group.id,
    groupName: detail.group.name,
    groupDate: detail.group.date,
    shared,
    currency: detail.group.currency,
  };
  const person = (id: string) => people.get(id) ?? { id, name: '?', contactId: null };
  const make = (otherId: string, direction: DebtDirection, status: GroupDebt['status'], amount: bigint, date: string | null): GroupDebt => {
    const other = person(otherId);
    return {
      ...base,
      key: `${detail.group.id}:${otherId}:${direction}:${status}`,
      direction,
      personName: other.name,
      contactId: other.contactId,
      amount,
      status,
      date,
    };
  };

  if (view.transfers.length > 0) {
    const date = lastDate([detail.group.date, ...detail.expenses.map((expense) => expense.date)]);
    return view.transfers.flatMap((transfer) => {
      if (transfer.fromId === youId) return [make(transfer.toId, 'i_owe', 'pending', transfer.amount, date)];
      if (transfer.toId === youId) return [make(transfer.fromId, 'owed_to_me', 'pending', transfer.amount, date)];
      return [];
    });
  }

  // Saldado: queda como historial lo que se pagaron entre ustedes.
  const history = new Map<string, { otherId: string; direction: DebtDirection; amount: bigint; date: string | null }>();
  for (const settlement of detail.settlements) {
    if (!settlement.confirmed) continue;
    const mine = settlement.fromId === youId ? 'i_owe' : settlement.toId === youId ? 'owed_to_me' : null;
    if (!mine) continue;
    const otherId = mine === 'i_owe' ? settlement.toId : settlement.fromId;
    const key = `${otherId}:${mine}`;
    const item = history.get(key) ?? { otherId, direction: mine, amount: 0n, date: null };
    item.amount += settlement.amount;
    item.date = lastDate([item.date, settlement.date]);
    history.set(key, item);
  }
  return [...history.values()].map((item) => make(item.otherId, item.direction, 'settled', item.amount, item.date));
}

/**
 * Deudas de todos los grupos de `userId`: los propios (eres el participante `isMe`) y los de
 * otros donde te enlazaron. Las personas se cruzan con tus contactos por contacto o por amistad.
 */
export function groupDebts(userId: string, own: GroupDetail[], shared: SharedGroup[], contacts: ContactRecord[]): GroupDebt[] {
  const byId = new Map(contacts.map((contact) => [contact.id, contact]));
  const byFriend = new Map(contacts.filter((contact) => contact.friendUserId).map((contact) => [contact.friendUserId!, contact]));
  const resolve = (id: string, fallback: string, contact: ContactRecord | undefined): Participant =>
    contact ? { id, name: contact.nickname?.trim() || contact.name, contactId: contact.id } : { id, name: fallback, contactId: null };

  const result: GroupDebt[] = [];
  for (const detail of own) {
    const you = detail.participants.find((participant) => participant.isMe);
    if (!you) continue;
    const people = new Map(
      detail.participants.map((participant) => [
        participant.id,
        resolve(
          participant.id,
          participant.name,
          (participant.contactId ? byId.get(participant.contactId) : undefined) ??
            (participant.linkedUserId ? byFriend.get(participant.linkedUserId) : undefined),
        ),
      ]),
    );
    result.push(...fromGroup(detail, you.id, false, people));
  }
  for (const { ownerId, detail } of shared) {
    const you = detail.participants.find((participant) => participant.linkedUserId === userId);
    if (!you) continue;
    // Los contactos del dueño no son tuyos: solo se cruza por amistad (el dueño o un amigo en común).
    const people = new Map(
      detail.participants.map((participant) => {
        const accountId = participant.isMe ? ownerId : participant.linkedUserId;
        return [participant.id, resolve(participant.id, participant.name, accountId ? byFriend.get(accountId) : undefined)];
      }),
    );
    result.push(...fromGroup(detail, you.id, true, people));
  }
  return result;
}
