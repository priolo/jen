import { JsonCommand } from "@shared/update.js"



/**
 * Un ITEM gestibile da un PROXY: ha un `id` e, opzionalmente, una `revision`
 * incrementata da ogni layer che applica un UPDATE.
 */
export type ItemProxy = { id: string, revision?: number }

/**
 * Contratto comune di tutti i PROXY: leggere e scrivere ITEM identificati da un `id`.
 *
 * I PROXY si compongono a "pipeline" (pattern decorator): ognuno aggiunge una responsabilità
 * e delega il resto al PROXY successivo:
 * - `ArrayDataProxy`     (terminale) memoria interna, non delega a nessuno
 * - `CachedProxy`        cache in memoria davanti a un altro PROXY
 * - `EmitterProxy`       emette eventi a ogni operazione
 * - `ServerRemoteProxy`  notifica i CLIENT remoti sottoscritti agli ITEM
 * - `ClientRemoteProxy`  replica sul CLIENT i dati del ServerRemoteProxy
 */
export interface ICrudProxy<T extends ItemProxy> {
	/** Restituisce l'ITEM già disponibile in memoria senza I/O. `undefined` se non presente */
	getItem(id: string): T | undefined
	/** Recupera un ITEM per `id`. `undefined` se non esiste */
	load(id: string): Promise<T | undefined>
	/** Recupera gli ITEM che soddisfano il `filter` (tutti se omesso) */
	loadAll(filter?: Partial<T>): Promise<T[]>
	/** Crea o sostituisce l'ITEM (upsert per `id`). Restituisce l'ITEM salvato */
	save(item: T): Promise<T>
	/** Applica dei comandi a un ITEM esistente. Restituisce l'ITEM aggiornato, `undefined` se non esiste */
	update(id: string, commands: JsonCommand[]): Promise<T | undefined>
	/** Elimina l'ITEM. `true` se è stato eliminato */
	delete(id: string): Promise<boolean>

	/** Il PROXY successivo nella pipeline */
	getProxy(): ICrudProxy<T> | undefined
}

/**
 * Classe base di un PROXY: per default delega ogni operazione al PROXY successivo.
 * Le sottoclassi sovrascrivono solo le operazioni a cui vogliono aggiungere un comportamento.
 *
 * Senza un PROXY successivo le letture restituiscono "vuoto" (`undefined`, `[]`, `false`)
 * e `save` restituisce l'ITEM ricevuto.
 */
export abstract class CrudProxy<T extends ItemProxy> implements ICrudProxy<T> {

	constructor(
		protected proxy?: ICrudProxy<T>
	) { }

	getItem(id: string): T | undefined {
		return this.proxy?.getItem(id)
	}

	async load(id: string): Promise<T | undefined> {
		return this.proxy?.load(id)
	}

	async loadAll(filter?: Partial<T>): Promise<T[]> {
		return (await this.proxy?.loadAll(filter)) ?? []
	}

	async save(item: T): Promise<T> {
		return (await this.proxy?.save(item)) ?? item
	}

	async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		return this.proxy?.update(id, commands)
	}

	async delete(id: string): Promise<boolean> {
		return (await this.proxy?.delete(id)) ?? false
	}

	getProxy(): ICrudProxy<T> | undefined {
		return this.proxy
	}

	setProxy(proxy: ICrudProxy<T>): void {
		this.proxy = proxy
	}
}
