/**
 * Test di integrazione dell'intera pipeline.
 *
 * Stack server:  ServerRemoteProxy → CachedProxy → ArrayDataProxy (il "DB")
 * Stack client:  ClientRemoteProxy → ArrayDataProxy (lo store locale)
 *
 * I transport sono mock in-process che consegnano gli envelope direttamente ai proxy
 * (come farebbe il WebSocket). `settle()` attende che tutti i messaggi in volo siano stati elaborati.
 */

import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { CachedProxy } from "../CachedProxy.js"
import { ClientRemoteProxy } from "../ClientRemoteProxy.js"
import { Envelope, RemoteTransport } from "../RemoteTransport.js"
import { ServerRemoteProxy } from "../ServerRemoteProxy.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type Room = { id: string; name: string; tags?: string[]; revision?: number }

function buildPipeline() {

	const db: Room[] = [
		{ id: 'room-1', name: 'General', tags: ['a'] },
		{ id: 'room-2', name: 'Random' },
	]

	const inflight: Promise<void>[] = []
	const settle = async () => {
		while (inflight.length) await Promise.all(inflight.splice(0))
	}

	const cache = new CachedProxy<Room>(new ArrayDataProxy(db))
	const server = new ServerRemoteProxy<Room>('rooms', cache)
	const clients: Record<string, ClientRemoteProxy<Room>> = {}
	const stores: Record<string, Room[]> = {}

	for (const clientId of ['user-1', 'user-2', 'user-3']) {
		stores[clientId] = []
		clients[clientId] = new ClientRemoteProxy<Room>('rooms', clientId, new ArrayDataProxy(stores[clientId]))
	}

	const clientTransport: RemoteTransport = {
		sendMessage: (envelope) => { inflight.push(server.onMessage(envelope as Envelope)) }
	}
	// il server consegna l'envelope a tutti i client: ognuno scarta quelli non destinati a lui
	const serverTransport: RemoteTransport = {
		sendMessage: (envelope) => {
			for (const client of Object.values(clients)) inflight.push(client.onMessage(envelope as Envelope))
		}
	}
	for (const client of Object.values(clients)) client.setTransport(clientTransport)
	server.setTransport(serverTransport)

	return { db, cache, server, settle, c1: clients['user-1'], c2: clients['user-2'], c3: clients['user-3'], stores }
}

const setName = (value: string) => [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value }]

describe('Pipeline - integrazione completa', () => {

	// --- subscribe / snapshot ---

	test('subscribe - il client riceve lo snapshot e il server mette l\'item in cache', async () => {
		const { cache, c1, settle } = buildPipeline()
		c1.subscribe('room-1')
		await settle()

		expect((await c1.load('room-1'))!.name).toBe('General')
		expect(cache.getItem('room-1')).toBeDefined()
		expect(cache.getItem('room-2')).toBeUndefined()
	})

	test('subscribe - un item inesistente non crea nulla nel client', async () => {
		const { c1, settle } = buildPipeline()
		c1.subscribe('nope')
		await settle()
		expect(await c1.load('nope')).toBeUndefined()
	})

	test('loadAll del client - restituisce solo gli item ricevuti con subscribe', async () => {
		const { c1, settle } = buildPipeline()
		expect(await c1.loadAll()).toHaveLength(0)
		c1.subscribe('room-1')
		await settle()
		const items = await c1.loadAll()
		expect(items.map(i => i.id)).toEqual(['room-1'])
	})

	test('unsubscribe - il client non riceve più gli aggiornamenti', async () => {
		const { c1, c2, server, settle } = buildPipeline()
		c1.subscribe('room-1')
		await settle()
		c1.unsubscribe('room-1')
		await settle()

		await server.update('room-1', setName('Server rename'))
		await settle()
		expect((await c1.load('room-1'))!.name).toBe('General')
		expect(c2).toBeDefined()
	})

	// --- save ---

	test('save - arriva al db e ai client sottoscritti', async () => {
		const { c1, c2, db, settle } = buildPipeline()
		c2.subscribe('room-new')
		await settle()

		const saved = await c1.save({ id: 'room-new', name: 'New Room' })
		await settle()

		expect(saved.name).toBe('New Room')
		expect(db.find(r => r.id === 'room-new')?.name).toBe('New Room')
		expect((await c2.load('room-new'))!.name).toBe('New Room')
	})

	test('save - un client non sottoscritto non riceve l\'item', async () => {
		const { c1, c3, settle } = buildPipeline()
		await c1.save({ id: 'room-new', name: 'New Room' })
		await settle()
		expect(await c3.load('room-new')).toBeUndefined()
	})

	test('save - chi salva diventa sottoscritto e riceve gli update successivi', async () => {
		const { c1, server, settle } = buildPipeline()
		await c1.save({ id: 'room-new', name: 'New Room' })
		await settle()
		await server.update('room-new', setName('Renamed'))
		await settle()
		expect((await c1.load('room-new'))!.name).toBe('Renamed')
	})

	test('save - senza id: client, server e db usano lo stesso id', async () => {
		const { c1, db, settle } = buildPipeline()
		const saved = await c1.save({ name: 'Auto' } as Room)
		await settle()
		expect(db.filter(r => r.name === 'Auto')).toHaveLength(1)
		expect(db.find(r => r.name === 'Auto')!.id).toBe(saved.id)
	})

	// --- update ---

	test('update - arriva al db e agli altri client', async () => {
		const { c1, c2, db, cache, settle } = buildPipeline()
		c1.subscribe('room-1')
		c2.subscribe('room-1')
		await settle()

		const item = await c1.update('room-1', setName('Updated Name'))
		await settle()

		expect(item!.name).toBe('Updated Name')
		expect(db.find(r => r.id === 'room-1')!.name).toBe('Updated Name')
		expect(cache.getItem('room-1')!.name).toBe('Updated Name')
		expect((await c2.load('room-1'))!.name).toBe('Updated Name')
	})

	test('update - ogni livello applica i comandi una sola volta (anche su array)', async () => {
		const { c1, c2, db, cache, settle } = buildPipeline()
		c1.subscribe('room-1')
		c2.subscribe('room-1')
		await settle()

		await c1.update('room-1', [{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'b' }])
		await settle()

		expect(db[0].tags).toEqual(['a', 'b'])
		expect(cache.getItem('room-1')!.tags).toEqual(['a', 'b'])
		expect((await c1.load('room-1'))!.tags).toEqual(['a', 'b'])
		expect((await c2.load('room-1'))!.tags).toEqual(['a', 'b'])
	})

	test('update - revision allineata tra db, cache e client dopo più update', async () => {
		const { c1, c2, db, cache, settle } = buildPipeline()
		c1.subscribe('room-1')
		c2.subscribe('room-1')
		await settle()

		await c1.update('room-1', setName('A'))
		await settle()
		await c1.update('room-1', setName('B'))
		await settle()

		expect(db[0].revision).toBe(2)
		expect(cache.getItem('room-1')!.revision).toBe(2)
		expect((await c1.load('room-1'))!.revision).toBe(2)
		expect((await c2.load('room-1'))!.revision).toBe(2)
	})

	test('update - un client non sottoscritto non riceve nulla', async () => {
		const { c1, c3, settle } = buildPipeline()
		c1.subscribe('room-1')
		await settle()
		await c1.update('room-1', setName('X'))
		await settle()
		expect(await c3.load('room-1')).toBeUndefined()
	})

	test('update dal server (es. agente) - arriva a tutti i client sottoscritti', async () => {
		const { c1, c2, server, db, settle } = buildPipeline()
		c1.subscribe('room-1')
		c2.subscribe('room-1')
		await settle()

		await server.update('room-1', [{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'agent' }])
		await settle()

		expect(db[0].tags).toEqual(['a', 'agent'])
		expect((await c1.load('room-1'))!.tags).toEqual(['a', 'agent'])
		expect((await c2.load('room-1'))!.tags).toEqual(['a', 'agent'])
	})

	test('update di un item non caricato in cache dal server - lo carica e lo aggiorna', async () => {
		const { c1, db, cache, settle } = buildPipeline()
		expect(cache.getItem('room-2')).toBeUndefined()
		await c1.save({ id: 'room-2', name: 'Random' })
		cache.evict('room-2')
		await c1.update('room-2', setName('Renamed'))
		await settle()
		expect(db.find(r => r.id === 'room-2')!.name).toBe('Renamed')
	})

	// --- delete ---

	test('delete - elimina dal db e dai client sottoscritti', async () => {
		const { c1, c2, db, cache, settle } = buildPipeline()
		c1.subscribe('room-2')
		c2.subscribe('room-2')
		await settle()

		expect(await c1.delete('room-2')).toBe(true)
		await settle()

		expect(db.find(r => r.id === 'room-2')).toBeUndefined()
		expect(cache.getItem('room-2')).toBeUndefined()
		expect(await c1.load('room-2')).toBeUndefined()
		expect(await c2.load('room-2')).toBeUndefined()
	})

	test('delete - un item non in cache viene eliminato comunque dal db', async () => {
		const { c1, db, cache, settle } = buildPipeline()
		expect(cache.getItem('room-2')).toBeUndefined()
		await c1.delete('room-2')
		await settle()
		expect(db.find(r => r.id === 'room-2')).toBeUndefined()
	})

	// --- più client ---

	test('i client si vedono a vicenda: tutti convergono sullo stesso stato', async () => {
		const { c1, c2, c3, settle } = buildPipeline()
		for (const c of [c1, c2, c3]) c.subscribe('room-1')
		await settle()

		await c1.update('room-1', setName('From 1'))
		await settle()
		await c2.update('room-1', [{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'x' }])
		await settle()

		for (const c of [c1, c2, c3]) {
			expect(await c.load('room-1')).toMatchObject({ name: 'From 1', tags: ['a', 'x'], revision: 2 })
		}
	})
})
