import { CachedProxy } from "../CachedProxy.js"
import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { CrudProxy } from "../CrudProxy.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type TestItem = { id: string; name: string; tags?: string[]; revision?: number }

const setName = (value: string) => [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value }]

/** conta le chiamate ricevute dal proxy successivo */
class SpyProxy extends ArrayDataProxy<TestItem> {
	calls = { load: 0, loadAll: 0, save: 0, update: 0, delete: 0 }
	failNextUpdate = false
	async load(id: string) { this.calls.load++; return super.load(id) }
	async loadAll(f?: Partial<TestItem>) { this.calls.loadAll++; return super.loadAll(f) }
	async save(i: TestItem) { this.calls.save++; return super.save(i) }
	async update(id: string, c: any) {
		this.calls.update++
		if (this.failNextUpdate) throw new Error('db error')
		return super.update(id, c)
	}
	async delete(id: string) { this.calls.delete++; return super.delete(id) }
}

describe('CachedProxy', () => {

	let source: TestItem[]
	let store: SpyProxy
	let proxy: CachedProxy<TestItem>

	beforeEach(() => {
		source = [
			{ id: '1', name: 'Alice' },
			{ id: '2', name: 'Bob' },
		]
		store = new SpyProxy(source)
		proxy = new CachedProxy(store)
	})

	// --- getItem ---

	test('getItem - undefined prima del load e senza interrogare lo store', () => {
		expect(proxy.getItem('1')).toBeUndefined()
		expect(store.calls.load).toBe(0)
	})

	// --- load ---

	test('load - recupera dallo store e mette in cache', async () => {
		const item = await proxy.load('1')
		expect(item).toEqual({ id: '1', name: 'Alice' })
		expect(proxy.getItem('1')).toBe(item)
	})

	test('load - la seconda chiamata usa la cache e non lo store', async () => {
		const first = await proxy.load('1')
		source[0].name = 'Changed in store'
		const second = await proxy.load('1')
		expect(second).toBe(first)
		expect(second!.name).toBe('Alice')
		expect(store.calls.load).toBe(1)
	})

	test('load - richieste concorrenti dello stesso item fanno una sola richiesta', async () => {
		const [a, b] = await Promise.all([proxy.load('1'), proxy.load('1')])
		expect(a).toBe(b)
		expect(store.calls.load).toBe(1)
	})

	test('load - id mancante: undefined e non in cache', async () => {
		expect(await proxy.load('999')).toBeUndefined()
		expect(proxy.getItem('999')).toBeUndefined()
	})

	test('load - un item mancante viene richiesto di nuovo (non si cacha l\'assenza)', async () => {
		await proxy.load('3')
		source.push({ id: '3', name: 'Carl' })
		expect((await proxy.load('3'))?.name).toBe('Carl')
	})

	// --- loadAll ---

	test('loadAll - passa il filtro allo store e mette in cache i risultati', async () => {
		const items = await proxy.loadAll({ name: 'Bob' })
		expect(items).toHaveLength(1)
		expect(proxy.getItem('2')).toBe(items[0])
		expect(proxy.getItem('1')).toBeUndefined()
	})

	test('loadAll - interroga sempre lo store', async () => {
		await proxy.loadAll()
		await proxy.loadAll()
		expect(store.calls.loadAll).toBe(2)
	})

	test('loadAll - un item già in cache mantiene la stessa istanza', async () => {
		const cached = await proxy.load('1')
		const items = await proxy.loadAll()
		expect(items.find(i => i.id === '1')).toBe(cached)
	})

	// --- save ---

	test('save - scrive sullo store e mette in cache', async () => {
		const saved = await proxy.save({ id: '3', name: 'Charlie' })
		expect(source.find(i => i.id === '3')?.name).toBe('Charlie')
		expect(proxy.getItem('3')).toBe(saved)
	})

	test('save - sostituisce l\'item in cache', async () => {
		await proxy.load('1')
		const saved = await proxy.save({ id: '1', name: 'Alice 2' })
		expect(proxy.getItem('1')).toBe(saved)
		expect(proxy.getItem('1')!.name).toBe('Alice 2')
	})

	test('save - senza proxy successivo cacha l\'item ricevuto', async () => {
		const alone = new CachedProxy<TestItem>()
		const item = { id: '1', name: 'A' }
		expect(await alone.save(item)).toBe(item)
		expect(alone.getItem('1')).toBe(item)
	})

	// --- update ---

	test('update - item in cache: aggiorna cache e store (una volta sola)', async () => {
		await proxy.save({ id: '3', name: 'C', tags: ['a'] })
		const item = await proxy.update('3', [{ type: TYPE_JSON_COMMAND.UPDATE, path: 'tags', value: 'b' }])
		expect(item!.tags).toEqual(['a', 'b'])
		expect(source.find(i => i.id === '3')!.tags).toEqual(['a', 'b'])
	})

	test('update - incrementa revision in cache', async () => {
		await proxy.load('1')
		await proxy.update('1', setName('X'))
		await proxy.update('1', setName('Y'))
		expect(proxy.getItem('1')).toMatchObject({ name: 'Y', revision: 2 })
	})

	test('update - cache e store restano allineati', async () => {
		await proxy.load('1')
		await proxy.update('1', setName('X'))
		expect(source[0]).toEqual(proxy.getItem('1'))
	})

	test('update - item non in cache: lo carica, lo aggiorna e lo mette in cache', async () => {
		const item = await proxy.update('1', setName('X'))
		expect(item!.name).toBe('X')
		expect(source[0].name).toBe('X')
		expect(proxy.getItem('1')).toBe(item)
	})

	test('update - item inesistente: undefined e nessuna scrittura', async () => {
		expect(await proxy.update('999', setName('X'))).toBeUndefined()
		expect(store.calls.update).toBe(0)
	})

	test('update - se lo store fallisce l\'item esce dalla cache e l\'errore si propaga', async () => {
		await proxy.load('1')
		store.failNextUpdate = true
		await expect(proxy.update('1', setName('X'))).rejects.toThrow('db error')
		expect(proxy.getItem('1')).toBeUndefined()
		expect((await proxy.load('1'))!.name).toBe('Alice')
	})

	// --- delete ---

	test('delete - rimuove da cache e store', async () => {
		await proxy.load('1')
		expect(await proxy.delete('1')).toBe(true)
		expect(proxy.getItem('1')).toBeUndefined()
		expect(source.find(i => i.id === '1')).toBeUndefined()
	})

	test('delete - elimina dallo store anche un item non in cache', async () => {
		expect(await proxy.delete('1')).toBe(true)
		expect(source.find(i => i.id === '1')).toBeUndefined()
	})

	test('delete - false se l\'item non esiste', async () => {
		expect(await proxy.delete('999')).toBe(false)
	})

	// --- evict / clear ---

	test('evict - toglie un item dalla cache senza toccare lo store', async () => {
		await proxy.load('1')
		proxy.evict('1')
		expect(proxy.getItem('1')).toBeUndefined()
		expect(source).toHaveLength(2)
	})

	test('clear - svuota la cache senza toccare lo store', async () => {
		await proxy.loadAll()
		proxy.clear()
		expect(proxy.getItem('1')).toBeUndefined()
		expect(proxy.getItem('2')).toBeUndefined()
		expect(source).toHaveLength(2)
	})

	test('è un CrudProxy e il proxy successivo è raggiungibile', () => {
		expect(proxy).toBeInstanceOf(CrudProxy)
		expect(proxy.getProxy()).toBe(store)
	})
})
