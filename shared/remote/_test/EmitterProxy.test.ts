import { jest } from "@jest/globals"
import { EmitterProxy } from "../EmitterProxy.js"
import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type TestItem = { id: string; name: string; revision?: number }

function makeProxy(source: TestItem[]) {
	const proxy = new EmitterProxy<TestItem>(new ArrayDataProxy(source))
	const emit = jest.spyOn(proxy.emitter, 'emit')
	return { proxy, emit }
}

const setName = (value: string) => [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value }]

describe('EmitterProxy', () => {

	let source: TestItem[]

	beforeEach(() => {
		source = [
			{ id: '1', name: 'Alice' },
			{ id: '2', name: 'Bob' },
		]
	})

	test('load - emette "load" con l\'item', async () => {
		const { proxy, emit } = makeProxy(source)
		const item = await proxy.load('1')
		expect(emit).toHaveBeenCalledWith('load', item)
	})

	test('load - id inesistente: nessun evento', async () => {
		const { proxy, emit } = makeProxy(source)
		expect(await proxy.load('999')).toBeUndefined()
		expect(emit).not.toHaveBeenCalled()
	})

	test('loadAll - emette "load-all" con l\'array di item', async () => {
		const { proxy, emit } = makeProxy(source)
		const items = await proxy.loadAll()
		expect(items).toHaveLength(2)
		expect(emit).toHaveBeenCalledWith('load-all', items)
	})

	test('save - emette "set" con l\'item salvato', async () => {
		const { proxy, emit } = makeProxy(source)
		const item = await proxy.save({ id: '3', name: 'Charlie' })
		expect(emit).toHaveBeenCalledWith('set', item)
		expect(source).toHaveLength(3)
	})

	test('update - emette "update" con l\'item aggiornato', async () => {
		const { proxy, emit } = makeProxy(source)
		const item = await proxy.update('1', setName('X'))
		expect(item!.name).toBe('X')
		expect(emit).toHaveBeenCalledWith('update', item)
	})

	test('update - item inesistente: nessun evento', async () => {
		const { proxy, emit } = makeProxy(source)
		expect(await proxy.update('999', setName('X'))).toBeUndefined()
		expect(emit).not.toHaveBeenCalled()
	})

	test('delete - emette "delete" con l\'id', async () => {
		const { proxy, emit } = makeProxy(source)
		expect(await proxy.delete('1')).toBe(true)
		expect(emit).toHaveBeenCalledWith('delete', '1')
	})

	test('delete - item inesistente: nessun evento', async () => {
		const { proxy, emit } = makeProxy(source)
		expect(await proxy.delete('999')).toBe(false)
		expect(emit).not.toHaveBeenCalled()
	})

	test('i dati non vengono alterati: tutto è delegato al proxy successivo', async () => {
		const { proxy } = makeProxy(source)
		expect(await proxy.load('1')).toEqual({ id: '1', name: 'Alice' })
		await proxy.update('2', setName('B'))
		expect(source[1].name).toBe('B')
	})

	test('i listener registrati su emitter ricevono gli eventi', async () => {
		const { proxy } = makeProxy(source)
		const received: any[] = []
		proxy.emitter.on('set', (e: any) => received.push(e))
		await proxy.save({ id: '3', name: 'C' })
		expect(received).toHaveLength(1)
	})
})
