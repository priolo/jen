import { applyJsonCommand, JsonCommand } from "@shared/update.js"
import { CrudProxy, ICrudProxy, ItemProxy } from "./CrudProxy.js"



/**
 * Cache in memoria (write-through) davanti a un altro PROXY.
 *
 * - le letture (`load`) usano la cache e interrogano il PROXY successivo solo se l'ITEM manca
 * - le scritture (`save`, `update`, `delete`) aggiornano la cache e vengono sempre propagate al PROXY successivo
 *
 * La cache non ha limiti né scadenze: cresce finché non si chiama `evict`/`clear`.
 * Gli ITEM in cache sono gli oggetti restituiti ai chiamanti (stessa istanza).
 */
export class CachedProxy<T extends ItemProxy> extends CrudProxy<T> {

	constructor(
		proxy?: ICrudProxy<T>,
		protected items: Map<string, T> = new Map(),
	) {
		super(proxy)
	}

	/** load in corso per id: due `load` concorrenti dello stesso ITEM fanno una sola richiesta */
	private pending = new Map<string, Promise<T | undefined>>()

	/**
	 * Restituisce l'ITEM dalla cache. `undefined` se non è in cache (non interroga il PROXY successivo)
	 */
	getItem(id: string): T | undefined {
		return this.items.get(id)
	}

	/**
	 * Restituisce l'ITEM dalla cache, se manca lo carica dal PROXY successivo e lo mette in cache
	 */
	async load(id: string): Promise<T | undefined> {
		const cached = this.items.get(id)
		if (cached) return cached

		let request = this.pending.get(id)
		if (!request) {
			request = this.proxy?.load(id)
				.then(item => {
					if (item) this.items.set(id, item)
					return item
				})
				.finally(() => this.pending.delete(id))
			if (!request) return undefined
			this.pending.set(id, request)
		}
		return request
	}

	/**
	 * Carica dal PROXY successivo (la cache non può sapere quali ITEM soddisfano il `filter`).
	 * Gli ITEM già in cache restano quelli in cache: l'istanza restituita è sempre la stessa di `getItem`
	 */
	async loadAll(filter?: Partial<T>): Promise<T[]> {
		const loaded = await this.proxy?.loadAll(filter) ?? []
		return loaded.map(item => {
			const cached = this.items.get(item.id)
			if (cached) return cached
			this.items.set(item.id, item)
			return item
		})
	}

	// --- WRITE ---

	async save(item: T): Promise<T> {
		const saved = await this.proxy?.save(item) ?? item
		this.items.set(saved.id, saved)
		return saved
	}

	/**
	 * Applica i comandi all'ITEM in cache (caricandolo se serve) e li propaga al PROXY successivo.
	 * Se la propagazione fallisce l'ITEM esce dalla cache, così il prossimo `load` lo rilegge
	 */
	async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		const item = await this.load(id)
		if (!item) return undefined
		for (const cmd of commands) applyJsonCommand(item, cmd)
		item.revision = (item.revision ?? 0) + 1
		try {
			await this.proxy?.update(id, commands)
		} catch (error) {
			this.items.delete(id)
			throw error
		}
		return item
	}

	/**
	 * Elimina l'ITEM dalla cache e dal PROXY successivo (anche se non era in cache)
	 */
	async delete(id: string): Promise<boolean> {
		const wasCached = this.items.delete(id)
		if (!this.proxy) return wasCached
		return this.proxy.delete(id)
	}

	// --- CACHE ---

	/** Toglie un ITEM dalla cache senza toccare il PROXY successivo (il prossimo `load` lo rilegge) */
	evict(id: string): void {
		this.items.delete(id)
	}

	/** Svuota la cache senza toccare il PROXY successivo */
	clear(): void {
		this.items.clear()
	}
}
