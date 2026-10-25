import { EventEmitter } from "@priolo/jon-utils"
import { JsonCommand } from "@shared/update.js"
import { CrudProxy, ICrudProxy, ItemProxy } from "./CrudProxy.js"



/**
 * Eventi emessi da `EmitterProxy` (`emitter.on(EMITTER_EVENT.SET, ...)`)
 */
export enum EMITTER_EVENT {
	/** un ITEM è stato letto: payload = ITEM */
	LOAD = "load",
	/** più ITEM sono stati letti: payload = ITEM[] */
	LOAD_ALL = "load-all",
	/** un ITEM è stato creato o sostituito: payload = ITEM */
	SET = "set",
	/** un ITEM è stato aggiornato: payload = ITEM */
	UPDATE = "update",
	/** un ITEM è stato eliminato: payload = id */
	DELETE = "delete",
}

/**
 * Non cambia i dati: delega al PROXY successivo ed emette un evento a ogni operazione riuscita.
 * Un evento viene emesso solo se l'operazione ha trovato/modificato qualcosa
 * (es. `load` di un id inesistente o `delete` di un ITEM mancante non emettono nulla).
 */
export class EmitterProxy<T extends ItemProxy> extends CrudProxy<T> {

	constructor(proxy?: ICrudProxy<T>) {
		super(proxy)
	}

	readonly emitter: EventEmitter = new EventEmitter()

	async load(id: string): Promise<T | undefined> {
		const item = await super.load(id)
		if (item) this.emitter.emit(EMITTER_EVENT.LOAD, item)
		return item
	}

	async loadAll(filter?: Partial<T>): Promise<T[]> {
		const items = await super.loadAll(filter)
		this.emitter.emit(EMITTER_EVENT.LOAD_ALL, items)
		return items
	}

	async save(item: T): Promise<T> {
		const saved = await super.save(item)
		this.emitter.emit(EMITTER_EVENT.SET, saved)
		return saved
	}

	async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		const item = await super.update(id, commands)
		if (item) this.emitter.emit(EMITTER_EVENT.UPDATE, item)
		return item
	}

	async delete(id: string): Promise<boolean> {
		const deleted = await super.delete(id)
		if (deleted) this.emitter.emit(EMITTER_EVENT.DELETE, id)
		return deleted
	}
}
