import { applyJsonCommand, JsonCommand } from "@shared/update.js"
import { CrudProxy, ItemProxy } from "./CrudProxy.js"



/**
 * PROXY terminale: la "memoria interna" è un array di ITEM, non delega a nessun altro PROXY.
 *
 * L'array `source` contiene copie private degli ITEM e ogni lettura restituisce una copia:
 * modificare un ITEM restituito non altera lo store (come farebbe un DB)
 * e un PROXY a monte (es. `CachedProxy`) non condivide mai gli oggetti con questo.
 */
export class ArrayDataProxy<T extends ItemProxy> extends CrudProxy<T> {

	constructor(
		protected source: T[] = [],
	) {
		super()
	}

	getItem(id: string): T | undefined {
		const item = this.source.find(item => item.id === id)
		return item === undefined ? undefined : structuredClone(item)
	} 

	async load(id: string): Promise<T | undefined> {
		return this.getItem(id)
	}

	/**
	 * Il `filter` è un confronto di uguaglianza stretta sui campi di primo livello
	 */
	async loadAll(filter?: Partial<T>): Promise<T[]> {
		const keys = filter ? Object.keys(filter) : []
		return this.source
			.filter(item => keys.every(key => (item as any)[key] === (filter as any)[key]))
			.map(item => structuredClone(item))
	}

	/**
	 * Upsert per `id`. Se l'ITEM non ha `id` ne viene generato uno (sull'ITEM ricevuto)
	 */
	async save(item: T): Promise<T> {
		if (!item.id) item.id = crypto.randomUUID()
		const copy = structuredClone(item)
		const index = this.source.findIndex(i => i.id === item.id)
		if (index === -1) this.source.push(copy)
		else this.source[index] = copy
		return structuredClone(copy)
	}

	async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		const item = this.source.find(item => item.id === id)
		if (!item) return undefined
		for (const cmd of commands) applyJsonCommand(item, cmd)
		item.revision = (item.revision ?? 0) + 1
		return structuredClone(item)
	}

	async delete(id: string): Promise<boolean> {
		const index = this.source.findIndex(item => item.id === id)
		if (index === -1) return false
		this.source.splice(index, 1)
		return true
	}
}
