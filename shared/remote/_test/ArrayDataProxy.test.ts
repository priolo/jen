import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type TestItem = { id: string; name: string; tags?: string[]; revision?: number }

describe('ArrayDataProxy', () => {

	let source: TestItem[]
	let proxy: ArrayDataProxy<TestItem>

	beforeEach(() => {
		source = [
			{ id: '1', name: 'Alice' },
			{ id: '2', name: 'Bob' },
		]
		proxy = new ArrayDataProxy(source)
	})

	test('è terminale: non ha un proxy successivo', () => {
		expect(proxy.getProxy()).toBeUndefined()
	})

	// --- getItem / load ---

	test('getItem - restituisce l\'item per id, senza I/O', () => {
		expect(proxy.getItem('1')).toEqual({ id: '1', name: 'Alice' })
		expect(proxy.getItem('999')).toBeUndefined()
	})

	test('load - restituisce item per id', async () => {
		expect(await proxy.load('1')).toEqual({ id: '1', name: 'Alice' })
	})

	test('load - restituisce undefined per id mancante', async () => {
		expect(await proxy.load('999')).toBeUndefined()
	})

	test('load - restituisce una copia: modificarla non altera lo store', async () => {
		const item = await proxy.load('1')
		item!.name = 'Changed'
		expect(source[0].name).toBe('Alice')
		expect((await proxy.load('1'))!.name).toBe('Alice')
	})

	// --- loadAll ---

	test('loadAll - senza filtro restituisce tutti gli item', async () => {
		expect(await proxy.loadAll()).toHaveLength(2)
	})

	test('loadAll - filtra per campo', async () => {
		const items = await proxy.loadAll({ name: 'Alice' })
		expect(items).toHaveLength(1)
		expect(items[0].id).toBe('1')
	})

	test('loadAll - restituisce lista vuota se nessun match', async () => {
		expect(await proxy.loadAll({ name: 'Zzz' })).toHaveLength(0)
	})

	test('loadAll - restituisce copie (né l\'array né gli item sono quelli dello store)', async () => {
		const items = await proxy.loadAll()
		items.push({ id: '99', name: 'Extra' })
		items[0].name = 'Changed'
		expect(source).toHaveLength(2)
		expect(source[0].name).toBe('Alice')
	})

	// --- save ---

	test('save - un item nuovo viene aggiunto allo store', async () => {
		const item = await proxy.save({ id: '3', name: 'Charlie' })
		expect(item.id).toBe('3')
		expect(source).toHaveLength(3)
		expect(source[2].name).toBe('Charlie')
	})

	test('save - un item con id esistente viene sostituito (upsert)', async () => {
		await proxy.save({ id: '1', name: 'Alice 2' })
		expect(source).toHaveLength(2)
		expect(source[0].name).toBe('Alice 2')
	})

	test('save - senza id ne genera uno', async () => {
		const item = await proxy.save({ name: 'NoId' } as TestItem)
		expect(item.id).toBeTruthy()
		expect(source.find(i => i.id === item.id)).toBeDefined()
	})

	test('save - lo store non condivide l\'oggetto salvato', async () => {
		const input: TestItem = { id: '3', name: 'Charlie' }
		await proxy.save(input)
		input.name = 'Changed'
		expect(source[2].name).toBe('Charlie')
	})

	// --- update ---

	test('update - SET su campo radice', async () => {
		await proxy.update('1', [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'Alice Updated' }])
		expect(source[0].name).toBe('Alice Updated')
	})

	test('update - restituisce l\'item modificato e incrementa revision', async () => {
		const item = await proxy.update('1', [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'Alice Updated' }])
		expect(item?.name).toBe('Alice Updated')
		expect(item?.revision).toBe(1)
		expect(source[0].revision).toBe(1)
	})

	test('update - applica tutti i comandi', async () => {
		await proxy.save({ id: '3', name: 'C', tags: ['a'] })
		await proxy.update('3', [
			{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'C2' },
			{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'b' },
		])
		expect(source[2]).toMatchObject({ name: 'C2', tags: ['a', 'b'], revision: 1 })
	})

	test('update - restituisce undefined per id mancante', async () => {
		expect(await proxy.update('999', [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'X' }])).toBeUndefined()
	})

	// --- delete ---

	test('delete - rimuove item dallo store', async () => {
		expect(await proxy.delete('1')).toBe(true)
		expect(source).toHaveLength(1)
		expect(source[0].id).toBe('2')
	})

	test('delete - restituisce false per id mancante', async () => {
		expect(await proxy.delete('999')).toBe(false)
		expect(source).toHaveLength(2)
	})
})
