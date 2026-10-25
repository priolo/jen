/**
 * Test di integrazione dell'intera pipeline di decorator.
 *
 * Stack server:  InMemoryProxy → CachedProxy → ServerRemoteProxy
 * Stack client:  InMemoryProxy → CachedProxy → ClientRemoteProxy
 *
 * I transport sono mock sincroni che instradano i messaggi direttamente
 * tra i proxy, simulando la comunicazione WebSocket.
 */

import { CachedProxy } from "../CachedProxy.js"
import { ClientRemoteProxy } from "../ClientRemoteProxy.js"
import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { RemoteTransport } from "../RemoteTransport.js"
import { ServerRemoteProxy } from "../ServerRemoteProxy.js"

type Room = { id: string; name: string; revision?: number }

function buildPipeline() {

	const serverSource: Room[] = [
		{ id: 'room-1', name: 'General' },
		{ id: 'room-2', name: 'Random' },
	]

	// --- server stack ---
	const serverProxy = new ServerRemoteProxy<Room>(
		'rooms',
		new CachedProxy(new ArrayDataProxy(serverSource))
	)
	
	// --- client stacks ---
	const client1 = new ClientRemoteProxy<Room>('rooms', 'user-1', new ArrayDataProxy([]))
	const client2 = new ClientRemoteProxy<Room>('rooms', 'user-2', new ArrayDataProxy([]))

	// --- transport mock ---
	// client → server
	const clientTransport: RemoteTransport = {
		sendMessage: (msg) => serverProxy.onMessage(msg as any)
	}
	// server → tutti i client
	const serverTransport: RemoteTransport = {
		sendMessage: (msg) => {
			client1.onMessage(msg as any)
			client2.onMessage(msg as any)
		}
	}

	client1.setTransport(clientTransport)
	client2.setTransport(clientTransport)
	serverProxy.setTransport(serverTransport)

	return { serverProxy, serverSource, client1, client2 }
}

describe('Pipeline - integrazione completa', () => {

	// --- subscribe / snapshot ---

	test('subscribe - il client riceve uno snapshot con i dati corretti', async () => {
		const { serverProxy, client1 } = buildPipeline()
		client1.subscribe('room-1')

		// il transport è sincrono ma onMessage è async: attendiamo il tick
		await new Promise (resolve => setTimeout(resolve, 100))

		const item = await client1.load('room-1')
		expect(item).toBeDefined()
		expect(item!.name).toBe('General')
		
		const serverCacheProxy = serverProxy.getProxy() as CachedProxy<Room>
		expect(serverCacheProxy.getItem('room-1')).toBeDefined()
	})

	// --- loadAll ---

	test('loadAll - recupera tutti gli elementi correntemente disponibili sul server', async () => {
		const { client1, serverSource } = buildPipeline()
		const items = await client1.loadAll()
		
		expect(items).toBeDefined()
		expect(items.length).toBe(serverSource.length)
		expect(items[0].id).toBe('room-1')
	})

	// --- save ---

	test('save - crea/aggiorna un elemento sul server e notifica i client iscritti', async () => {
		const { client1, client2, serverSource } = buildPipeline()
		
		// setup: client2 si iscrive alla nuova stanza che verrà creata
		client2.subscribe('room-new')
		await new Promise(resolve => setTimeout(resolve, 50))
		
		const newItem: Room = { id: 'room-new', name: 'New Room' }
		const savedItem = await client1.save(newItem)
		
		expect(savedItem).toBeDefined()
		expect(savedItem.id).toBe('room-new')
		
		// check: serverSource deve aver ricevuto l'update
		const foundOnServer = serverSource.find(r => r.id === 'room-new')
		expect(foundOnServer).toBeDefined()
		expect(foundOnServer!.name).toBe('New Room')
		
		// wait for ticks
		await new Promise(resolve => setTimeout(resolve, 50))
		
		// check: client2 deve aver ricevuto l'aggiornamento
		const client2Item = await client2.load('room-new')
		expect(client2Item).toBeDefined()
		expect(client2Item!.name).toBe('New Room')
	})

	// --- update ---

	test('update - aggiorna parzialmente un elemento e notifica i client', async () => {
		const { client1, client2, serverSource } = buildPipeline()
		
		// setup: entrambi i client si iscrivono
		client1.subscribe('room-1')
		client2.subscribe('room-1')
		await new Promise(resolve => setTimeout(resolve, 50))
		
		const updatedItem = await client1.update('room-1', [{ type: 'set', path: 'name', value: 'Updated Name' }])
		expect(updatedItem).toBeDefined()
		expect(updatedItem!.name).toBe('Updated Name')
		
		// check: serverSource deve essere aggiornato
		const serverItem = serverSource.find(r => r.id === 'room-1')
		expect(serverItem).toBeDefined()
		expect(serverItem!.name).toBe('Updated Name')
		
		// wait per propagazione a client2
		await new Promise(resolve => setTimeout(resolve, 50))
		
		// check: client2 deve avere il dato aggiornato
		const client2Item = await client2.load('room-1')
		expect(client2Item).toBeDefined()
		expect(client2Item!.name).toBe('Updated Name')
	})

	// --- delete ---

	test('delete - rimuove un elemento e notifica i client', async () => {
		const { client1, client2, serverSource } = buildPipeline()
		
		// setup: i client si iscrivono alla stanza da eliminare
		client1.subscribe('room-2')
		client2.subscribe('room-2')
		await new Promise(resolve => setTimeout(resolve, 50))
		
		const isDeleted = await client1.delete('room-2')
		expect(isDeleted).toBe(true)
		
		// check: serverSource non deve più contenere l'elemento
		expect(serverSource.find(r => r.id === 'room-2')).toBeUndefined()
		
		await new Promise(resolve => setTimeout(resolve, 50))
		
		// check: la stanza deve essere stata rimossa dalla cache di client2
		const client2Item = await client2.load('room-2')
		expect(client2Item).toBeUndefined()
	})


})
