import { ItemProxy } from "@shared/remote/RemoteProxy.js"
import { JsonCommand } from "@shared/update.js"



/**
 * Permette di recuperare e settare dati da un array di oggetti
 */
export interface ICrudProxy<T extends ItemProxy> {
    getItem(id: string): T | undefined
    load(id: string): Promise<T | undefined>
    loadAll(filter?: Partial<T>): Promise<T[]>
    save(item: T): Promise<T>
    update(id: string, commands: JsonCommand[], parent?: ICrudProxy<T>): Promise<T | undefined>
    delete(id: string): Promise<boolean>

    getProxy(): ICrudProxy<T>
}

/**
 * Permette di recuperare e settare dati da un array di oggetti
 * Classe astratta comoda per essere implementata
 */
export abstract class CrudProxy<T extends ItemProxy> implements ICrudProxy<T> {
    
    constructor(
        protected proxy?: ICrudProxy<T>
    ) {}

    getItem(id: string): T | undefined {
        return this.proxy?.getItem(id)
    }
    /**
     * Recupera un ITEM tramite ID, se non è presente restituisce undefined
     */
    load(id: string): Promise<T | undefined> {
        return this.proxy?.load(id)
    }
    loadAll(filter?: any): Promise<T[]> {
        return this.proxy?.loadAll(filter) ?? Promise.resolve([])
    }
    save(item: T): Promise<T> {
        return this.proxy?.save(item)
    }
    update(id: string, commands: JsonCommand[], parent?: ICrudProxy<T>): Promise<T> {
        return this.proxy?.update(id, commands, parent)
    }
    delete(id: string): Promise<boolean> {
        return this.proxy?.delete(id) ?? Promise.resolve(false)
    }


    getProxy(): ICrudProxy<T> {
        return this.proxy
    }
    setProxy(proxy: ICrudProxy<T>): void {
        this.proxy = proxy
    }
}

