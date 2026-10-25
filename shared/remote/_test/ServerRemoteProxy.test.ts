import { ServerRemoteProxy } from "../ServerRemoteProxy.js"
import { CachedProxy } from "../CachedProxy.js"
import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { MESSAGE_TYPE } from "../Message.js"
import { ENVELOPE_TYPE, Envelope, RemoteTransport } from "../RemoteTransport.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type TestItem = { id: string; name: string; revision?: number }

function makeServer(source: TestItem[]) {
	const server = new ServerRemoteProxy<TestItem>('test-proxy', new CachedProxy(new ArrayDataProxy(source)))
	const sent: Envelope[] = []
	const transport: RemoteTransport = { sendMessage: (msg) => { sent.push(msg as Envelope) } }
	server.setTransport(transport)
	return { server, sent }
}

function toServer(from: string | undefined, message: any, proxyId = 'test-proxy', type = ENVELOPE_TYPE.TO_SERVER): Envelope {
	return { type, from, proxyId, message }
}
const sub = (clientId: string, itemId: string) => toServer(clientId, { type: MESSAGE_TYPE.SUBSCRIBE, itemId })
const unsub = (clientId: string, itemId: string) => toServer(clientId, { type: MESSAGE_TYPE.UNSUBSCRIBE, itemId })
const setName = (value: string) => [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value }]

describe('ServerRemoteProxy', () => {

	let source: TestItem[]

	beforeEach(() => {
		source = [
			{ id: '1', name: 'Alice' },
			{ id: '2', name: 'Bob' },
		]
	})

	// --- SUBSCRIBE ---

	test('SUBSCRIBE - invia SNAPSHOT con i dati dell\'item al client', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({
			type: ENVELOPE_TYPE.TO_CLIENT,
			to: 'client1',
			proxyId: 'test-proxy',
			message: { type: MESSAGE_TYPE.SNAPSHOT, itemId: '1', item: { id: '1', name: 'Alice' } },
		})
	})

	test('SUBSCRIBE - due client sullo stesso item ricevono entrambi lo snapshot', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(sub('client2', '1'))
		expect(sent.map(e => e.to)).toEqual(['client1', 'client2'])
	})

	test('SUBSCRIBE - item inesistente: nessuno snapshot ma il client resta sottoscritto', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', 'new'))
		expect(sent).toHaveLength(0)
		await server.save({ id: 'new', name: 'New' })
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({ to: 'client1', message: { type: MESSAGE_TYPE.SAVE, itemId: 'new' } })
	})

	// --- UNSUBSCRIBE ---

	test('UNSUBSCRIBE - il client non riceve più le modifiche', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(unsub('client1', '1'))
		sent.length = 0
		await server.update('1', setName('X'))
		expect(sent).toHaveLength(0)
	})

	// --- SAVE dal client ---

	test('SAVE - salva sullo store, sottoscrive il client e gli invia l\'item salvato', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.SAVE, itemId: '3', item: { id: '3', name: 'Charlie' } }))
		expect(source.find(i => i.id === '3')?.name).toBe('Charlie')
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({ to: 'client1', message: { type: MESSAGE_TYPE.SAVE, itemId: '3', item: { id: '3', name: 'Charlie' } } })
	})

	test('SAVE - viene notificato anche agli altri client sottoscritti', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client2', '3'))
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.SAVE, itemId: '3', item: { id: '3', name: 'Charlie' } }))
		expect(sent.map(e => e.to).sort()).toEqual(['client1', 'client2'])
	})

	// --- UPDATE dal client ---

	test('UPDATE - aggiorna lo store e notifica gli altri client ma non chi l\'ha inviato', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(sub('client2', '1'))
		sent.length = 0
		const commands = setName('Alice 2')
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.UPDATE, itemId: '1', commands }))
		expect(source[0].name).toBe('Alice 2')
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({ to: 'client2', message: { type: MESSAGE_TYPE.UPDATE, itemId: '1', commands } })
	})

	test('UPDATE - item inesistente: nessuna notifica', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client2', '999'))
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.UPDATE, itemId: '999', commands: setName('X') }))
		expect(sent).toHaveLength(0)
	})

	test('UPDATE - viene applicato una sola volta (anche con cache sopra lo store)', async () => {
		const { server } = makeServer(source)
		source[0] = { id: '1', name: 'Alice', tags: ['a'] } as any
		await server.onMessage(toServer('client1', {
			type: MESSAGE_TYPE.UPDATE, itemId: '1',
			commands: [{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'b' }]
		}))
		expect((source[0] as any).tags).toEqual(['a', 'b'])
	})

	// --- DELETE dal client ---

	test('DELETE - elimina dallo store, notifica gli altri client e azzera i listener', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(sub('client2', '1'))
		sent.length = 0
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.DELETE, itemId: '1' }))
		expect(source.find(i => i.id === '1')).toBeUndefined()
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({ to: 'client2', message: { type: MESSAGE_TYPE.DELETE, itemId: '1' } })

		sent.length = 0
		await server.save({ id: '1', name: 'Again' })
		expect(sent).toHaveLength(0)
	})

	test('DELETE - item inesistente: nessuna notifica', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client2', '999'))
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.DELETE, itemId: '999' }))
		expect(sent).toHaveLength(0)
	})

	// --- scritture dirette sul server (es. un agente) ---

	test('save diretto - notifica tutti i listener', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		sent.length = 0
		const saved = await server.save({ id: '1', name: 'Alice 2' })
		expect(saved.name).toBe('Alice 2')
		expect(sent).toHaveLength(1)
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.SAVE, itemId: '1', item: { name: 'Alice 2' } })
	})

	test('update diretto - aggiorna lo store e notifica tutti i listener', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(sub('client2', '1'))
		sent.length = 0
		const item = await server.update('1', setName('X'))
		expect(item!.name).toBe('X')
		expect(source[0].name).toBe('X')
		expect(sent.map(e => e.to)).toEqual(['client1', 'client2'])
		expect(sent[0].message.type).toBe(MESSAGE_TYPE.UPDATE)
	})

	test('update diretto su item inesistente - undefined e nessuna notifica', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '999'))
		expect(await server.update('999', setName('X'))).toBeUndefined()
		expect(sent).toHaveLength(0)
	})

	test('delete diretto - elimina e notifica i listener', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		sent.length = 0
		expect(await server.delete('1')).toBe(true)
		expect(sent).toHaveLength(1)
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.DELETE, itemId: '1' })
	})

	test('le notifiche vanno solo ai listener dell\'item modificato', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(sub('client1', '1'))
		await server.onMessage(sub('client2', '2'))
		sent.length = 0
		await server.update('1', setName('X'))
		expect(sent.map(e => e.to)).toEqual(['client1'])
	})

	// --- filtraggio envelope ---

	test('ignora envelope con proxyId errato', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.SUBSCRIBE, itemId: '1' }, 'wrong-proxy'))
		expect(sent).toHaveLength(0)
	})

	test('ignora envelope TO_CLIENT (solo TO_SERVER accettati)', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(toServer('client1', { type: MESSAGE_TYPE.SUBSCRIBE, itemId: '1' }, 'test-proxy', ENVELOPE_TYPE.TO_CLIENT))
		expect(sent).toHaveLength(0)
	})

	test('ignora envelope senza campo "from"', async () => {
		const { server, sent } = makeServer(source)
		await server.onMessage(toServer(undefined, { type: MESSAGE_TYPE.SUBSCRIBE, itemId: '1' }))
		expect(sent).toHaveLength(0)
	})

	// --- autorizzazione ---

	test('authorize - se nega il messaggio non viene eseguito', async () => {
		class Guarded extends ServerRemoteProxy<TestItem> {
			protected authorize(envelope: Envelope) { return envelope.from === 'allowed' }
		}
		const server = new Guarded('test-proxy', new CachedProxy(new ArrayDataProxy(source)))
		const sent: Envelope[] = []
		server.setTransport({ sendMessage: (e) => { sent.push(e as Envelope) } })

		await server.onMessage(sub('intruder', '1'))
		await server.onMessage(toServer('intruder', { type: MESSAGE_TYPE.DELETE, itemId: '1' }))
		expect(sent).toHaveLength(0)
		expect(source).toHaveLength(2)

		await server.onMessage(sub('allowed', '1'))
		expect(sent).toHaveLength(1)
	})

	// --- gestione listener ---

	test('addListenerInItem / removeListenerFromItem', async () => {
		const { server, sent } = makeServer(source)
		server.addListenerInItem('1', 'client1')
		server.addListenerInItem('1', 'client2')
		await server.update('1', setName('A'))
		expect(sent.map(e => e.to)).toEqual(['client1', 'client2'])

		sent.length = 0
		server.removeListenerFromItem('1', 'client1')
		await server.update('1', setName('B'))
		expect(sent.map(e => e.to)).toEqual(['client2'])
	})

	test('addListenerInItem - lo stesso client due volte riceve una sola notifica', async () => {
		const { server, sent } = makeServer(source)
		server.addListenerInItem('1', 'client1')
		server.addListenerInItem('1', 'client1')
		await server.update('1', setName('A'))
		expect(sent).toHaveLength(1)
	})

	test('removeAllListenersFromItem - rimuove tutti i listener di un item', async () => {
		const { server, sent } = makeServer(source)
		server.addListenerInItem('1', 'client1')
		server.addListenerInItem('1', 'client2')
		server.removeAllListenersFromItem('1')
		await server.update('1', setName('A'))
		expect(sent).toHaveLength(0)
	})

	test('removeListenerInAllItems - rimuove un client da tutti gli item', async () => {
		const { server, sent } = makeServer(source)
		server.addListenerInItem('1', 'client1')
		server.addListenerInItem('2', 'client1')
		server.addListenerInItem('1', 'client2')
		server.removeListenerInAllItems('client1')
		await server.update('1', setName('A'))
		await server.update('2', setName('B'))
		expect(sent.map(e => e.to)).toEqual(['client2'])
	})
})
