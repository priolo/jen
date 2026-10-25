import { CrudProxy } from "../CrudProxy.js"
import { ArrayDataProxy } from "../ArrayDataProxy.js"
import { TYPE_JSON_COMMAND } from "../../update.js"

type TestItem = { id: string; name: string; revision?: number }

class PassThroughProxy extends CrudProxy<TestItem> { }

describe('CrudProxy (delega al proxy successivo)', () => {

	let source: TestItem[]
	let proxy: PassThroughProxy

	beforeEach(() => {
		source = [{ id: '1', name: 'Alice' }]
		proxy = new PassThroughProxy(new ArrayDataProxy(source))
	})

	test('getProxy / setProxy', () => {
		const next = new ArrayDataProxy<TestItem>([])
		proxy.setProxy(next)
		expect(proxy.getProxy()).toBe(next)
	})

	test('getItem e load delegano', async () => {
		expect(proxy.getItem('1')?.name).toBe('Alice')
		expect((await proxy.load('1'))?.name).toBe('Alice')
		expect(await proxy.load('999')).toBeUndefined()
	})

	test('loadAll delega, con filtro', async () => {
		expect(await proxy.loadAll()).toHaveLength(1)
		expect(await proxy.loadAll({ name: 'Zzz' })).toHaveLength(0)
	})

	test('save, update e delete delegano', async () => {
		await proxy.save({ id: '2', name: 'Bob' })
		expect(source).toHaveLength(2)
		await proxy.update('2', [{ type: TYPE_JSON_COMMAND.SET, path: 'name', value: 'B' }])
		expect(source[1].name).toBe('B')
		expect(await proxy.delete('2')).toBe(true)
		expect(source).toHaveLength(1)
	})

	describe('senza proxy successivo', () => {
		const alone = new PassThroughProxy()

		test('le letture restituiscono "vuoto"', async () => {
			expect(alone.getItem('1')).toBeUndefined()
			expect(await alone.load('1')).toBeUndefined()
			expect(await alone.loadAll()).toEqual([])
			expect(await alone.update('1', [])).toBeUndefined()
			expect(await alone.delete('1')).toBe(false)
		})

		test('save restituisce l\'item ricevuto', async () => {
			const item = { id: '1', name: 'A' }
			expect(await alone.save(item)).toBe(item)
		})
	})
})
