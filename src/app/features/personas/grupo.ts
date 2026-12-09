import { Component, computed, inject, input, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { formatDay, moneyToInput, parseMoneyInput, todayIn } from '../../core/format/format';
import { MoneyPipe } from '../../core/format/money.pipe';
import { apiErrorMessage } from '../../core/http-errors';
import { ProfileService } from '../../core/profile/profile.service';
import {
  SPLIT_MODE_LABELS,
  type Contact,
  type Expense,
  type Friend,
  type Participant,
  type Settlement,
  type Transfer,
  type ExpensePayload,
  type GroupDetail,
  type SplitMode,
} from './people.models';
import { PeopleService } from './people.service';
import { friendName, friendOptionLabel, sharedName } from './friends';
import { GroupExportButtons } from './group-export-buttons';
import { computeSplit, SplitError, type SplitResult } from './split.math';

export const DEFAULT_TIP_PERCENT = 10;
const transferKey = (transfer: Pick<Transfer, 'fromId' | 'toId'>) => `${transfer.fromId}→${transfer.toId}`;
/** Igual que en el backend: un recordatorio por amigo cada 20 horas. */
const REMINDER_COOLDOWN_MS = 20 * 60 * 60 * 1000;

interface ItemDraft {
  description: string;
  quantity: number;
  unitPrice: string;
  participantIds: string[];
}

interface SettleDraft {
  amount: string;
  date: string;
}

interface ExpenseDraft {
  description: string;
  date: string;
  payerId: string;
  mode: SplitMode;
  tip: boolean;
  amount: string;
  participantIds: string[];
  exact: Record<string, string>;
  items: ItemDraft[];
}

@Component({
  selector: 'app-personas-grupo',
  imports: [FormsModule, RouterLink, MoneyPipe, GroupExportButtons],
  templateUrl: './grupo.html',
  styleUrl: './grupo.scss',
})
export class PersonasGrupo {
  private readonly people = inject(PeopleService);
  private readonly profile = inject(ProfileService);
  private readonly router = inject(Router);

  /** Viene de la ruta /personas/gastos/:id. */
  readonly id = input.required<string>();

  protected readonly modes: SplitMode[] = ['equal', 'items', 'exact'];
  protected readonly modeLabels = SPLIT_MODE_LABELS;
  protected readonly tipPercent = DEFAULT_TIP_PERCENT;
  protected readonly formatDay = formatDay;

  protected readonly detail = signal<GroupDetail | null>(null);
  /** El chat del grupo sirve si hay al menos un amigo enlazado. */
  protected readonly hasLinkedFriends = computed(() => this.detail()?.participants.some((p) => p.linkedUserId) ?? false);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly friends = signal<Friend[]>([]);
  protected readonly loading = signal(true);
  protected readonly status = signal<{ kind: 'success' | 'error'; message: string } | null>(null);
  protected readonly busy = signal(false);
  protected readonly expenseFormOpen = signal(false);
  protected readonly editingExpenseId = signal<string | null>(null);
  protected readonly openExpenseId = signal<string | null>(null);
  protected readonly confirmDelete = signal<string | null>(null);
  protected readonly copied = signal(false);
  /** Pago que se está registrando (clave "de→a" de la transferencia). */
  protected readonly settling = signal<string | null>(null);
  /** Confirmación en dos pasos del enlace para invitados. */
  protected readonly confirmShare = signal<'renew' | 'disable' | null>(null);
  /** Persona (amigo enlazado) que se va a quitar, esperando confirmación. */
  protected readonly confirmRemoveId = signal<string | null>(null);

  protected draft: ExpenseDraft = this.emptyDraft();
  protected newParticipant = '';
  protected contactChoice = '';
  protected friendChoice = '';
  protected linkParticipantId = '';
  protected linkFriendId = '';
  protected settleDraft: SettleDraft = { amount: '', date: '' };
  protected readonly friendName = friendName;
  protected readonly friendOptionLabel = friendOptionLabel;

  protected readonly currency = computed(() => this.detail()?.group.currency ?? 'CLP');

  private readonly friendsById = computed(() => new Map(this.friends().map((friend) => [friend.userId, friend])));

  /**
   * Nombres para tu vista: a los amigos enlazados los ves con tu apodo (solo tú). Lo guardado en el
   * grupo, que ven los demás, es siempre su nombre real.
   */
  protected readonly names = computed(() => {
    const map = new Map<string, string>();
    const friends = this.friendsById();
    for (const participant of this.detail()?.participants ?? []) {
      const friend = participant.linkedUserId ? friends.get(participant.linkedUserId) : undefined;
      const name = friend?.nickname?.trim() || participant.name;
      map.set(participant.id, participant.isMe ? `${name} (tú)` : name);
    }
    return map;
  });

  protected readonly balanceRows = computed(() => {
    const detail = this.detail();
    if (!detail) return [];
    return detail.participants.map((participant) => {
      const balance = detail.balances.find((item) => item.participantId === participant.id);
      return {
        participant,
        paid: balance?.paid ?? '0',
        owed: balance?.owed ?? '0',
        balance: BigInt(balance?.balance ?? '0'),
      };
    });
  });

  protected readonly shareUrl = computed(() => {
    const token = this.detail()?.group.shareToken;
    return token ? `${location.origin}/compartido/${token}` : null;
  });

  /** Amigos que todavía no están enlazados a nadie del grupo. */
  protected readonly availableFriends = computed(() => {
    const used = new Set((this.detail()?.participants ?? []).map((participant) => participant.linkedUserId));
    return this.friends().filter((friend) => !used.has(friend.userId));
  });

  /** Personas del grupo que se pueden enlazar con un amigo (todas menos tú). */
  protected readonly linkable = computed(() => (this.detail()?.participants ?? []).filter((participant) => !participant.isMe));

  /** Igual que el backend: con gastos o pagos en el grupo no se puede quitar a alguien. */
  protected readonly inUse = computed(() => {
    const used = new Set<string>();
    const detail = this.detail();
    for (const expense of detail?.expenses ?? []) {
      used.add(expense.payerId);
      for (const share of expense.shares) used.add(share.participantId);
      for (const item of expense.items) for (const id of item.participantIds) used.add(id);
    }
    for (const settlement of detail?.settlements ?? []) {
      used.add(settlement.fromId);
      used.add(settlement.toId);
    }
    return used;
  });

  protected readonly participantsById = computed(
    () => new Map((this.detail()?.participants ?? []).map((participant) => [participant.id, participant])),
  );

  protected readonly pendingSettlements = computed(() => (this.detail()?.settlements ?? []).filter((item) => !item.confirmed));
  /** Avisos de pago por confirmar agrupados por "de→a": se muestran en la fila de esa deuda. */
  private readonly pendingByTransfer = computed(() => {
    const map = new Map<string, Settlement[]>();
    for (const settlement of this.pendingSettlements()) {
      const key = transferKey(settlement);
      map.set(key, [...(map.get(key) ?? []), settlement]);
    }
    return map;
  });
  /** Avisos que no calzan con ninguna deuda actual (se listan aparte para no perderlos). */
  protected readonly orphanPending = computed(() => {
    const keys = new Set((this.detail()?.transfers ?? []).map(transferKey));
    return this.pendingSettlements().filter((settlement) => !keys.has(transferKey(settlement)));
  });
  protected readonly confirmedSettlements = computed(() => (this.detail()?.settlements ?? []).filter((item) => item.confirmed));

  protected readonly availableContacts = computed(() => {
    const used = new Set((this.detail()?.participants ?? []).map((participant) => participant.contactId));
    return this.contacts().filter((contact) => !used.has(contact.id));
  });

  constructor() {
    effect(() => {
      void this.load(this.id());
    });
    void this.people
      .contacts()
      .then((contacts) => this.contacts.set(contacts))
      .catch(() => undefined);
    void this.people
      .friends()
      .then((friends) => this.friends.set(friends))
      .catch(() => undefined);
  }

  /** Carga el grupo. Devuelve false (y deja el error a la vista) si no se pudo. */
  private async load(id: string): Promise<boolean> {
    try {
      this.detail.set(await this.people.group(id));
      return true;
    } catch (error) {
      this.status.set({ kind: 'error', message: apiErrorMessage(error, 'No pudimos cargar el grupo.') });
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  /** Ejecuta una acción, recarga el grupo y muestra el resultado. */
  private async run(action: () => Promise<unknown>, success?: string): Promise<boolean> {
    this.busy.set(true);
    this.status.set(null);
    try {
      await action();
      // Si la recarga falla, queda su error a la vista en vez de un "listo" engañoso.
      if ((await this.load(this.id())) && success) this.status.set({ kind: 'success', message: success });
      return true;
    } catch (error) {
      this.status.set({ kind: 'error', message: apiErrorMessage(error) });
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** 1, -1 o 0 (las plantillas no aceptan literales BigInt como 0n). */
  protected sign(value: bigint): number {
    return value > 0n ? 1 : value < 0n ? -1 : 0;
  }

  protected abs(value: bigint): bigint {
    return value < 0n ? -value : value;
  }

  protected name(id: string): string {
    return this.names().get(id) ?? '—';
  }

  protected namesOf(ids: string[]): string {
    return ids.map((id) => this.name(id)).join(', ');
  }

  // --- Personas del grupo ------------------------------------------------------

  /** Amigo de Apaña enlazado a un contacto, si ese amigo todavía no está en el grupo. */
  private availableFriendOf(contact: Contact | undefined): Friend | undefined {
    return contact?.friendUserId ? this.availableFriends().find((item) => item.userId === contact.friendUserId) : undefined;
  }

  /** Opción del selector de contactos: el nombre con que quedará en el grupo (y tu apodo, si tiene). */
  protected contactOptionLabel(contact: Contact): string {
    const friend = this.availableFriendOf(contact);
    const name = friend ? sharedName(friend, contact) : contact.name;
    return contact.nickname && contact.nickname !== name ? `${contact.nickname} (${name})` : name;
  }

  protected async addParticipant(): Promise<void> {
    const chosen = this.friends().find((item) => item.userId === this.friendChoice);
    const contact = this.contacts().find((item) => item.id === (chosen ? chosen.contactId : this.contactChoice));
    // Un contacto enlazado a un amigo entra como amigo, salvo que ese amigo ya esté en el grupo.
    const friend = chosen ?? this.availableFriendOf(contact);
    // Se guarda el nombre real (lo ven el amigo y el enlace público), nunca tu apodo.
    const name = friend ? sharedName(friend, contact) : contact ? contact.name : this.newParticipant.trim();
    if (!name) return;
    const reset = () => {
      this.newParticipant = '';
      this.contactChoice = '';
      this.friendChoice = '';
    };
    // Si ese contacto ya está en el grupo (sin enlazar), se enlaza en vez de duplicar a la persona.
    const existing =
      friend && contact
        ? this.detail()?.participants.find((participant) => participant.contactId === contact.id && !participant.linkedUserId)
        : undefined;
    if (existing && friend) {
      const ok = await this.run(
        () => this.people.linkParticipant(this.id(), existing.id, friend.userId),
        'Ya estaba en el grupo: lo enlazamos con tu amigo y ahora ve el grupo.',
      );
      if (ok) reset();
      return;
    }
    const ok = await this.run(() =>
      this.people.addParticipant(this.id(), { name, contactId: contact?.id ?? null, friendId: friend?.userId ?? null }),
    );
    if (ok) reset();
  }

  /** Persona elegida en "Enlazar con un amigo" (para mostrar con quién está enlazada). */
  protected linkTarget(): Participant | undefined {
    return this.participantsById().get(this.linkParticipantId);
  }

  protected linkedFriendLabel(participant: Participant): string {
    const friend = participant.linkedUserId ? this.friendsById().get(participant.linkedUserId) : undefined;
    return friend ? friendName(friend) : participant.name;
  }

  protected async linkFriend(): Promise<void> {
    if (!this.linkParticipantId || !this.linkFriendId) return;
    const ok = await this.run(
      () => this.people.linkParticipant(this.id(), this.linkParticipantId, this.linkFriendId),
      'Listo: tu amigo ya ve el grupo y lo que debe.',
    );
    if (ok) {
      this.linkParticipantId = '';
      this.linkFriendId = '';
    }
  }

  protected async unlinkFriend(): Promise<void> {
    if (!this.linkParticipantId) return;
    const ok = await this.run(
      () => this.people.linkParticipant(this.id(), this.linkParticipantId, null),
      'Quitamos el enlace: esa persona ya no ve el grupo.',
    );
    if (ok) {
      this.linkParticipantId = '';
      this.linkFriendId = '';
    }
  }

  protected isFriend(id: string): boolean {
    return !!this.participantsById().get(id)?.linkedUserId;
  }

  /** Se puede recordar si es amigo con cuenta y no se le recordó en las últimas 20 horas. */
  protected canRemind(participant: Participant | undefined): boolean {
    if (!participant?.linkedUserId) return false;
    return !participant.remindedAt || Date.now() - new Date(participant.remindedAt).getTime() >= REMINDER_COOLDOWN_MS;
  }

  protected async remind(participantId: string): Promise<void> {
    await this.run(
      () => this.people.remind(this.id(), participantId),
      `Le recordamos a ${this.name(participantId)}: lo verá al abrir Apaña.`,
    );
  }

  protected async confirmSettlement(id: string): Promise<void> {
    await this.run(() => this.people.confirmSettlement(this.id(), id), 'Confirmamos el pago: ya cuenta en los saldos.');
  }

  protected async rejectSettlement(id: string): Promise<void> {
    await this.run(() => this.people.deleteSettlement(this.id(), id), 'Rechazamos el aviso de pago.');
  }

  /** A un amigo enlazado se le pide confirmar (deja de ver el grupo); al resto se le quita al tiro. */
  protected askRemoveParticipant(participant: Participant): void {
    if (participant.linkedUserId) this.confirmRemoveId.set(participant.id);
    else void this.removeParticipant(participant.id);
  }

  protected async removeParticipant(id: string): Promise<void> {
    await this.run(() => this.people.removeParticipant(this.id(), id));
    this.confirmRemoveId.set(null);
  }

  // --- Gastos ------------------------------------------------------------------

  private emptyDraft(): ExpenseDraft {
    const participants = this.detail()?.participants ?? [];
    return {
      description: '',
      date: todayIn(this.profile.timezone()),
      payerId: participants.find((participant) => participant.isMe)?.id ?? participants[0]?.id ?? '',
      mode: 'equal',
      tip: false,
      amount: '',
      participantIds: participants.map((participant) => participant.id),
      exact: {},
      items: [],
    };
  }

  protected newItem(): ItemDraft {
    return { description: '', quantity: 1, unitPrice: '', participantIds: [] };
  }

  protected openNewExpense(): void {
    this.draft = this.emptyDraft();
    this.editingExpenseId.set(null);
    this.expenseFormOpen.set(true);
    this.scrollToForm();
  }

  /** En el celular el formulario queda arriba, fuera de la vista: se lleva la pantalla hasta él. */
  private scrollToForm(): void {
    setTimeout(() => document.getElementById('form-gasto')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  protected openEditExpense(expense: Expense): void {
    const currency = this.currency();
    this.draft = {
      description: expense.description,
      date: expense.date,
      payerId: expense.payerId,
      mode: expense.mode,
      tip: expense.tipPercent > 0,
      amount: expense.mode === 'equal' ? moneyToInput(expense.subtotal, currency) : '',
      participantIds: expense.shares.map((share) => share.participantId),
      exact: Object.fromEntries(expense.shares.map((share) => [share.participantId, moneyToInput(share.consumption, currency)])),
      items: expense.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitPrice: moneyToInput(item.unitPrice, currency),
        participantIds: [...item.participantIds],
      })),
    };
    this.editingExpenseId.set(expense.id);
    this.expenseFormOpen.set(true);
    this.scrollToForm();
  }

  protected setMode(mode: SplitMode): void {
    this.draft.mode = mode;
    if (mode === 'items' && this.draft.items.length === 0) this.draft.items = [this.newItem()];
  }

  protected toggle(list: string[], id: string): void {
    const index = list.indexOf(id);
    if (index >= 0) list.splice(index, 1);
    else list.push(id);
  }

  protected setAll(item: ItemDraft): void {
    const all = (this.detail()?.participants ?? []).map((participant) => participant.id);
    item.participantIds = item.participantIds.length === all.length ? [] : all;
  }

  protected addItem(): void {
    this.draft.items.push(this.newItem());
  }

  protected removeItem(index: number): void {
    this.draft.items.splice(index, 1);
  }

  /** Arma el payload; si algo no cuadra, devuelve el mensaje de error. */
  private buildPayload(): ExpensePayload | string {
    const draft = this.draft;
    const currency = this.currency();
    if (!draft.description.trim()) return 'Describe el gasto (ej. "Restorán", "Bencina").';
    if (!draft.payerId) return 'Indica quién pagó.';
    const base = {
      description: draft.description.trim(),
      date: draft.date,
      payerId: draft.payerId,
      mode: draft.mode,
      tipPercent: draft.tip ? DEFAULT_TIP_PERCENT : 0,
    };
    if (draft.mode === 'equal') {
      const amount = parseMoneyInput(draft.amount, currency);
      if (amount === null || amount <= 0n) return 'Escribe el monto total (sin propina).';
      if (draft.participantIds.length === 0) return 'Elige entre quiénes se divide.';
      return { ...base, amount: String(amount), participantIds: [...draft.participantIds] };
    }
    if (draft.mode === 'exact') {
      const exact = [];
      for (const [participantId, text] of Object.entries(draft.exact)) {
        if (!text.trim()) continue;
        const amount = parseMoneyInput(text, currency);
        if (amount === null || amount < 0n) return `Revisa el monto de ${this.name(participantId)}.`;
        if (amount > 0n) exact.push({ participantId, amount: String(amount) });
      }
      if (exact.length === 0) return 'Escribe cuánto consumió cada persona.';
      return { ...base, exact };
    }
    const items = [];
    for (const [index, item] of draft.items.entries()) {
      const unitPrice = parseMoneyInput(item.unitPrice, currency);
      if (!item.description.trim() && !item.unitPrice.trim()) continue;
      if (!item.description.trim()) return `Al ítem ${index + 1} le falta la descripción.`;
      if (unitPrice === null || unitPrice <= 0n) return `Revisa el precio de "${item.description}".`;
      if (item.participantIds.length === 0) return `Elige quién consumió "${item.description}".`;
      items.push({
        description: item.description.trim(),
        quantity: Math.max(1, Math.min(99, Math.trunc(item.quantity || 1))),
        unitPrice: String(unitPrice),
        participantIds: [...item.participantIds],
      });
    }
    if (items.length === 0) return 'Agrega los ítems de la boleta.';
    return { ...base, items };
  }

  private previewCache: { key: string; value: { result: SplitResult | null; error: string | null } } | null = null;

  /**
   * Vista previa con el mismo cálculo que hace el backend. La plantilla la pide en cada ciclo de
   * cambios: se recalcula solo si cambió el borrador (o el grupo).
   */
  protected preview(): { result: SplitResult | null; error: string | null } {
    const order = (this.detail()?.participants ?? []).map((participant) => participant.id);
    const key = JSON.stringify([this.draft, this.currency(), order]);
    if (this.previewCache?.key === key) return this.previewCache.value;
    const value = this.computePreview(order);
    this.previewCache = { key, value };
    return value;
  }

  private computePreview(order: string[]): { result: SplitResult | null; error: string | null } {
    const payload = this.buildPayload();
    if (typeof payload === 'string') return { result: null, error: null };
    try {
      const result = computeSplit({
        mode: payload.mode,
        order,
        amount: payload.amount ? BigInt(payload.amount) : undefined,
        participantIds: payload.participantIds,
        exact: payload.exact?.map((entry) => ({ participantId: entry.participantId, amount: BigInt(entry.amount) })),
        items: payload.items?.map((item) => ({ amount: BigInt(item.unitPrice) * BigInt(item.quantity), participantIds: item.participantIds })),
        tipPercent: payload.tipPercent,
      });
      return { result, error: null };
    } catch (error) {
      return { result: null, error: error instanceof SplitError ? error.message : 'No pudimos calcular el reparto.' };
    }
  }

  protected itemTotal(item: ItemDraft): bigint | null {
    const price = parseMoneyInput(item.unitPrice, this.currency());
    return price === null ? null : price * BigInt(Math.max(1, Math.trunc(item.quantity || 1)));
  }

  protected async saveExpense(): Promise<void> {
    const payload = this.buildPayload();
    if (typeof payload === 'string') {
      this.status.set({ kind: 'error', message: payload });
      return;
    }
    const editing = this.editingExpenseId();
    const ok = await this.run(
      () => (editing ? this.people.updateExpense(this.id(), editing, payload) : this.people.createExpense(this.id(), payload)),
      'Guardamos el gasto.',
    );
    if (ok) this.expenseFormOpen.set(false);
  }

  protected async deleteExpense(expense: Expense): Promise<void> {
    const ok = await this.run(() => this.people.deleteExpense(this.id(), expense.id), 'Eliminamos el gasto.');
    this.confirmDelete.set(null);
    // Si se estaba editando ese gasto, el formulario ya no tiene qué guardar.
    if (ok && this.editingExpenseId() === expense.id) {
      this.expenseFormOpen.set(false);
      this.editingExpenseId.set(null);
    }
  }

  // --- Pagos -------------------------------------------------------------------

  protected transferKey(transfer: Pick<Transfer, 'fromId' | 'toId'>): string {
    return transferKey(transfer);
  }

  /** Avisos de pago por confirmar de esa misma deuda (el amigo ya dijo que pagó). */
  protected pendingFor(transfer: Transfer): Settlement[] {
    return this.pendingByTransfer().get(transferKey(transfer)) ?? [];
  }

  /** Abre el formulario con el total y la fecha de hoy; se puede cambiar para un pago parcial. */
  protected startSettle(transfer: Transfer): void {
    this.settleDraft = { amount: moneyToInput(transfer.amount, this.currency()), date: todayIn(this.profile.timezone()) };
    this.settling.set(transferKey(transfer));
  }

  protected async settle(transfer: Transfer): Promise<void> {
    const amount = parseMoneyInput(this.settleDraft.amount, this.currency());
    if (amount === null || amount <= 0n) {
      this.status.set({ kind: 'error', message: 'Escribe el monto que se pagó.' });
      return;
    }
    if (!this.settleDraft.date) {
      this.status.set({ kind: 'error', message: 'Indica la fecha del pago.' });
      return;
    }
    const ok = await this.run(
      () =>
        this.people.createSettlement(this.id(), {
          fromId: transfer.fromId,
          toId: transfer.toId,
          amount: String(amount),
          date: this.settleDraft.date,
        }),
      `Registramos que ${this.name(transfer.fromId)} le pagó a ${this.name(transfer.toId)}.`,
    );
    if (ok) this.settling.set(null);
  }

  protected async deleteSettlement(id: string): Promise<void> {
    await this.run(() => this.people.deleteSettlement(this.id(), id));
  }

  // --- Enlace y grupo ----------------------------------------------------------

  protected async enableShare(): Promise<void> {
    await this.run(() => this.people.enableShare(this.id()), 'Listo: cualquiera con el enlace puede ver el grupo (sin editarlo).');
    this.confirmShare.set(null);
  }

  protected async disableShare(): Promise<void> {
    await this.run(() => this.people.disableShare(this.id()), 'Desactivamos el enlace: ya no funciona.');
    this.confirmShare.set(null);
  }

  protected async copyShare(): Promise<void> {
    const url = this.shareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.status.set({ kind: 'error', message: 'No pudimos copiar. Selecciona el enlace y cópialo a mano.' });
    }
  }

  protected async deleteGroup(): Promise<void> {
    this.busy.set(true);
    try {
      await this.people.deleteGroup(this.id());
      await this.router.navigate(['/personas/gastos']);
    } catch (error) {
      this.status.set({ kind: 'error', message: apiErrorMessage(error) });
      this.busy.set(false);
    }
  }
}
