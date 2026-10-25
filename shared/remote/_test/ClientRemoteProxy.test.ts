import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { ClientRemoteProxy } from "../ClientRemoteProxy.js"
import { MESSAGE_TYPE } from "../Message.js"
import { ItemProxy } from "../RemoteProxy.js"
import { ENVELOPE_TYPE, Envelope, RemoteTransport } from "../RemoteTransport.js"
import { TYPE_JSON_COMMAND } from "../../update.js"



type TestItem = ItemProxy & { name: string, tags?: string[] }

function makeClient(clientId = 'client1') {
	// lo store locale del client
	const source: TestItem[] = []
	// gli envelope inviati dal client al server
	const sent: Envelope[] = []

	const client = new ClientRemoteProxy<TestItem>('test-proxy', clientId, new ArrayDataProxy(source))
	const transport: RemoteTransport = { sendMessage: (msg) => { sent.push(msg as Envelope) } }
	client.setTransport(transport)

	return { client, source, sent }
}

/** envelope come lo invierebbe il server al client */
function fromServer(message: any, to = 'client1', proxyId = 'test-proxy'): Envelope {
	return { type: ENVELOPE_TYPE.TO_CLIENT, to, proxyId, message }
}

const snapshot = (item: TestItem) => ({ type: MESSAGE_TYPE.SNAPSHOT, itemId: item.id, item })

describe('ClientRemoteProxy', () => {

	// --- subscribe / unsubscribe ---

	test('subscribe - invia SUBSCRIBE al server', () => {
		const { client, sent } = makeClient()
		client.subscribe('item1')
		expect(sent).toHaveLength(1)
		expect(sent[0]).toMatchObject({
			type: ENVELOPE_TYPE.TO_SERVER,
			from: 'client1',
			proxyId: 'test-proxy',
			message: { type: MESSAGE_TYPE.SUBSCRIBE, itemId: 'item1' },
		})
	})

	test('unsubscribe - invia UNSUBSCRIBE al server', () => {
		const { client, sent } = makeClient()
		client.unsubscribe('item1')
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.UNSUBSCRIBE, itemId: 'item1' })
	})

	test('subscribe e unsubscribe sono concatenabili', () => {
		const { client, sent } = makeClient()
		expect(client.subscribe('a').unsubscribe('a')).toBe(client)
		expect(sent).toHaveLength(2)
	})

	// --- scritture locali: applicate subito e inviate al server ---

	test('save - salva in locale e invia SAVE con l\'item', async () => {
		const { client, source, sent } = makeClient()
		const saved = await client.save({ id: '1', name: 'Alice' })
		expect(saved.name).toBe('Alice')
		expect(source).toHaveLength(1)
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.SAVE, itemId: '1', item: { id: '1', name: 'Alice' } })
	})

	test('save - senza id lo genera, locale e messaggio usano lo stesso id', async () => {
		const { client, source, sent } = makeClient()
		const saved = await client.save({ name: 'NoId' } as TestItem)
		expect(saved.id).toBeTruthy()
		expect(source[0].id).toBe(saved.id)
		expect(sent[0].message.itemId).toBe(saved.id)
	})

	test('update - applica in locale e invia UPDATE con i comandi', async () => {
		const { client, source, sent } = makeClient()
		await client.save({ id: '1', name: 'Alice' })
		sent.length = 0
		const commands = [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'Alice 2' }]
		const item = await client.update('1', commands)
		expect(item!.name).toBe('Alice 2')
		expect(source[0].name).toBe('Alice 2')
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.UPDATE, itemId: '1', commands })
	})

	test('delete - elimina in locale e invia DELETE', async () => {
		const { client, source, sent } = makeClient()
		await client.save({ id: '1', name: 'Alice' })
		sent.length = 0
		expect(await client.delete('1')).toBe(true)
		expect(source).toHaveLength(0)
		expect(sent[0].message).toMatchObject({ type: MESSAGE_TYPE.DELETE, itemId: '1' })
	})

	// --- letture: solo locali ---

	test('load / loadAll / getItem - leggono solo i dati locali e non inviano nulla', async () => {
		const { client, sent } = makeClient()
		expect(await client.load('1')).toBeUndefined()
		expect(await client.loadAll()).toEqual([])
		expect(client.getItem('1')).toBeUndefined()
		expect(sent).toHaveLength(0)
	})

	// --- onMessage: messaggi dal server (non rimandati al server) ---

	test('SNAPSHOT - l\'item viene salvato in locale', async () => {
		const { client, sent } = makeClient()
		await client.onMessage(fromServer(snapshot({ id: '1', name: 'Alice' })))
		expect((await client.load('1'))!.name).toBe('Alice')
		expect(sent).toHaveLength(0)
	})

	test('SNAPSHOT senza item (item inesistente) - ignorato', async () => {
		const { client, source } = makeClient()
		await client.onMessage(fromServer({ type: MESSAGE_TYPE.SNAPSHOT, itemId: '1', item: undefined }))
		expect(source).toHaveLength(0)
	})

	test('SAVE - crea o sostituisce l\'item locale', async () => {
		const { client, source } = makeClient()
		await client.onMessage(fromServer({ type: MESSAGE_TYPE.SAVE, itemId: '1', item: { id: '1', name: 'A' } }))
		await client.onMessage(fromServer({ type: MESSAGE_TYPE.SAVE, itemId: '1', item: { id: '1', name: 'B' } }))
		expect(source).toHaveLength(1)
		expect(source[0].name).toBe('B')
	})

	test('UPDATE - applica i comandi all\'item locale', async () => {
		const { client } = makeClient()
		await client.onMessage(fromServer(snapshot({ id: '1', name: 'Alice' })))
		await client.onMessage(fromServer({
			type: MESSAGE_TYPE.UPDATE, itemId: '1',
			commands: [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'Alice 2' }]
		}))
		expect((await client.load('1'))!.name).toBe('Alice 2')
	})

	test('UPDATE - su item non presente in locale: nessun effetto', async () => {
		const { client, source } = makeClient()
		await client.onMessage(fromServer({
			type: MESSAGE_TYPE.UPDATE, itemId: '1',
			commands: [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'X' }]
		}))
		expect(source).toHaveLength(0)
	})

	test('DELETE - elimina l\'item locale', async () => {
		const { client } = makeClient()
		await client.onMessage(fromServer(snapshot({ id: '1', name: 'Alice' })))
		await client.onMessage(fromServer({ type: MESSAGE_TYPE.DELETE, itemId: '1' }))
		expect(await client.load('1')).toBeUndefined()
	})

	// --- filtraggio envelope ---

	test('ignora messaggio destinato ad altro client', async () => {
		const { client } = makeClient('client1')
		await client.onMessage(fromServer(snapshot({ id: '1', name: 'Alice' }), 'client2'))
		expect(await client.load('1')).toBeUndefined()
	})

	test('ignora messaggio con proxyId errato', async () => {
		const { client } = makeClient()
		await client.onMessage(fromServer(snapshot({ id: '1', name: 'Alice' }), 'client1', 'other-proxy'))
		expect(await client.load('1')).toBeUndefined()
	})

	test('ignora envelope TO_SERVER (solo TO_CLIENT accettati)', async () => {
		const { client } = makeClient()
		await client.onMessage({ ...fromServer(snapshot({ id: '1', name: 'Alice' })), type: ENVELOPE_TYPE.TO_SERVER })
		expect(await client.load('1')).toBeUndefined()
	})

	// --- transport ---

	test('senza transport le scritture funzionano solo in locale', async () => {
		const client = new ClientRemoteProxy<TestItem>('test-proxy', 'client1', new ArrayDataProxy([]))
		await expect(client.save({ id: '1', name: 'A' })).resolves.toBeDefined()
		expect(await client.load('1')).toBeDefined()
	})
})
