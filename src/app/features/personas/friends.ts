import type { BirthdayPerson } from '../../core/calendar/birthdays';
import type { Contact, Friend } from './people.models';

/** Nombre visible de un amigo: tu apodo para él si le pusiste uno. */
export function friendName(friend: Pick<Friend, 'displayName'> & { nickname?: string | null }): string {
  return friend.nickname?.trim() || friend.displayName?.trim() || 'Amigo sin nombre';
}

/** Tus apodos por id de cuenta del amigo (solo los que tienen apodo). Nunca se envían a nadie. */
export function nicknamesById(friends: Pick<Friend, 'userId' | 'nickname'>[]): Map<string, string> {
  return new Map(friends.flatMap((friend) => (friend.nickname?.trim() ? [[friend.userId, friend.nickname.trim()] as const] : [])));
}

/**
 * Nombre con que alguien queda en un grupo de gastos, que ven los amigos enlazados y el enlace
 * público: el nombre del amigo en su perfil o el nombre del contacto. Nunca tu apodo (es privado).
 */
export function sharedName(
  friend: Pick<Friend, 'displayName'> | null | undefined,
  contact: Pick<Contact, 'name'> | null | undefined,
): string {
  return friend?.displayName?.trim() || contact?.name.trim() || (friend ? 'Amigo sin nombre' : '');
}

/** Etiqueta para elegir a un amigo: tu apodo y, si es distinto, el nombre con que quedará ("Tito (Roberto)"). */
export function friendOptionLabel(friend: Pick<Friend, 'displayName' | 'nickname'>, contact?: Pick<Contact, 'name'> | null): string {
  const shown = sharedName(friend, contact);
  const own = friendName(friend);
  return own === shown ? shown : `${own} (${shown})`;
}

/**
 * Cumpleaños de contactos y amigos, sin duplicados: si un amigo está enlazado a un contacto,
 * manda el contacto (con tu apodo y el año, si lo anotaste) y el amigo solo completa la fecha
 * cuando el contacto no la tiene.
 */
export function birthdayPeople(contacts: Contact[], friends: Friend[]): BirthdayPerson[] {
  const byFriend = new Map(friends.map((friend) => [friend.userId, friend]));
  const linked = new Set<string>();
  const people: BirthdayPerson[] = contacts.map((contact) => {
    const friend = contact.friendUserId ? byFriend.get(contact.friendUserId) : undefined;
    if (!friend) return contact;
    linked.add(friend.userId);
    if (contact.birthDay && contact.birthMonth) return contact;
    return { ...contact, birthDay: friend.birthDay, birthMonth: friend.birthMonth, birthYear: null };
  });
  for (const friend of friends) {
    if (linked.has(friend.userId)) continue;
    people.push({
      id: `amigo-${friend.userId}`,
      name: friendName(friend),
      birthDay: friend.birthDay,
      birthMonth: friend.birthMonth,
      birthYear: null,
    });
  }
  return people;
}
