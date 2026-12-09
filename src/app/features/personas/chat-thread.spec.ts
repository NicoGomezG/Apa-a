import { TestBed } from '@angular/core/testing';
import { ProfileService } from '../../core/profile/profile.service';
import { ChatThread } from './chat-thread';
import { ChatService, type ChatThreadPage } from './chat.service';

describe('ChatThread', () => {
  afterEach(() => vi.restoreAllMocks());

  it('si se cierra mientras carga, no deja un intervalo andando', async () => {
    let resolve!: (page: ChatThreadPage) => void;
    const chat = {
      messages: vi.fn(() => new Promise<ChatThreadPage>((done) => (resolve = done))),
      markRead: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      imports: [ChatThread],
      providers: [
        { provide: ChatService, useValue: chat },
        { provide: ProfileService, useValue: { timezone: () => 'America/Santiago' } },
      ],
    });
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const fixture = TestBed.createComponent(ChatThread);
    fixture.componentRef.setInput('kind', 'friend');
    fixture.componentRef.setInput('threadId', 'u-bob');
    fixture.detectChanges();
    expect(chat.messages).toHaveBeenCalled();

    fixture.destroy();
    resolve({ title: 'Roberto', readOnly: false, owned: false, hasMore: false, messages: [] });
    await new Promise((done) => setTimeout(done));

    // El sondeo de la conversación es cada 4 s.
    expect(setIntervalSpy.mock.calls.filter(([, ms]) => ms === 4_000)).toHaveLength(0);
    expect(chat.markRead).not.toHaveBeenCalled();
  });

  it('abierta normalmente, avisa el título y revisa mensajes nuevos', async () => {
    const chat = {
      messages: vi.fn(async (): Promise<ChatThreadPage> => ({ title: 'Once', readOnly: false, owned: true, hasMore: false, messages: [] })),
      markRead: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      imports: [ChatThread],
      providers: [
        { provide: ChatService, useValue: chat },
        { provide: ProfileService, useValue: { timezone: () => 'America/Santiago' } },
      ],
    });
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const fixture = TestBed.createComponent(ChatThread);
    const opened = vi.fn();
    fixture.componentInstance.opened.subscribe(opened);
    fixture.componentRef.setInput('kind', 'group');
    fixture.componentRef.setInput('threadId', 'g1');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(opened).toHaveBeenCalledWith({ title: 'Once', readOnly: false, owned: true });
    expect(setIntervalSpy.mock.calls.filter(([, ms]) => ms === 4_000)).toHaveLength(1);
    fixture.destroy();
  });
});
