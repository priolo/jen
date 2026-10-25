import { DeleteMessage, Message, MESSAGE_TYPE, SaveMessage, SnapshotMessage, UpdateMessage } from "./Message.js"
import { ICrudProxy, ItemProxy } from "./CrudProxy.js"
import { RemoteProxy } from "./RemoteProxy.js"
import { Envelope, ENVELOPE_TYPE, RemoteTransport } from "./RemoteTransport.js"
import { JsonCommand } from "@shared/update.js"



/**
 * Il PROXY che vive sul SERVER: è la fonte di verità per i `ClientRemoteProxy`.
 *
 * - riceve i messaggi dei CLIENT (`onMessage`) e li esegue sul PROXY successivo (tipicamente un `CachedProxy` verso il DB)
 * - mantiene per ogni ITEM l'elenco dei CLIENT sottoscritti (LISTENER) e li avvisa delle modifiche
 * - anche le modifiche fatte direttamente sul server (`save`, `update`, `delete`, es. da un agente) vengono notificate ai LISTENER
 *
 * Il CLIENT che ha originato un UPDATE o un DELETE non riceve la notifica (li ha già applicati in locale).
 * Il CLIENT che ha originato un SAVE riceve l'ITEM salvato dal server (può avere `id` o valori generati).
 */
export class ServerRemoteProxy<T extends ItemProxy = any> extends RemoteProxy<T> {

	constructor(
		id: string,
		proxy?: ICrudProxy<T>,
		transport?: RemoteTransport,
	) {
		super(id, proxy, transport)
	}

	//#region LISTENERS

	/** itemId => ids dei CLIENT sottoscritti */
	private listener = new Map<string, Set<string>>()

	public addListenerInItem(itemId: string, listenerId: string): void {
		if (!this.listener.has(itemId)) this.listener.set(itemId, new Set())
		this.listener.get(itemId).add(listenerId)
	}

	public removeListenerFromItem(itemId: string, listenerId: string): void {
		const listeners = this.listener.get(itemId)
		if (!listeners) return
		listeners.delete(listenerId)
		if (listeners.size == 0) this.listener.delete(itemId)
	}

	public removeAllListenersFromItem(itemId: string): void {
		this.listener.delete(itemId)
	}

	/** Da chiamare quando un CLIENT si disconnette */
	public removeListenerInAllItems(listenerId: string): void {
		for (const itemId of [...this.listener.keys()]) {
			this.removeListenerFromItem(itemId, listenerId)
		}
	}

	//#endregion


	//#region CrudProxy: scritture dirette sul server (notificano i LISTENER)

	override async save(item: T): Promise<T> {
		const saved = await super.save(item)
		this.broadcast(<SaveMessage>{ type: MESSAGE_TYPE.SAVE, itemId: saved.id, item: saved })
		return saved
	}

	override async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		const item = await super.update(id, commands)
		if (item) this.broadcast(<UpdateMessage>{ type: MESSAGE_TYPE.UPDATE, itemId: id, commands })
		return item
	}

	override async delete(id: string): Promise<boolean> {
		const deleted = await super.delete(id)
		if (deleted) this.broadcastDelete(id)
		return deleted
	}

	//#endregion


	//#region RemoteProxy implementation

	/**
	 * Decide se il CLIENT (`envelope.from`) può eseguire il messaggio. Di default tutti.
	 * Sovrascrivere per controllare l'accesso ai singoli ITEM (es. l'utente è partecipante della CHAT)
	 */
	protected authorize(envelope: Envelope): boolean | Promise<boolean> {
		return true
	}

	override async onMessage(envelope: Envelope): Promise<void> {
		if (envelope.type != ENVELOPE_TYPE.TO_SERVER || !envelope.from || envelope.proxyId != this.id) return
		if (!(await this.authorize(envelope))) return

		const from = envelope.from
		const message = envelope.message

		switch (message.type) {

			// il CLIENT vuole ricevere gli aggiornamenti di un ITEM: gli invio lo stato attuale
			// se l'ITEM non esiste ancora il CLIENT resta sottoscritto e riceverà il SAVE della creazione
			case MESSAGE_TYPE.SUBSCRIBE: {
				this.addListenerInItem(message.itemId, from)
				const item = await this.load(message.itemId)
				if (!item) break
				this.sendMessageToClient(
					<SnapshotMessage>{ type: MESSAGE_TYPE.SNAPSHOT, itemId: item.id, item },
					from
				)
			} break

			case MESSAGE_TYPE.UNSUBSCRIBE: {
				this.removeListenerFromItem(message.itemId, from)
			} break

			// chi salva un ITEM ne diventa LISTENER e riceve l'ITEM salvato come tutti gli altri
			case MESSAGE_TYPE.SAVE: {
				const saved = await super.save((message as SaveMessage).item as T)
				this.addListenerInItem(saved.id, from)
				this.broadcast(<SaveMessage>{ type: MESSAGE_TYPE.SAVE, itemId: saved.id, item: saved })
			} break

			case MESSAGE_TYPE.UPDATE: {
				const commands = (message as UpdateMessage).commands
				const item = await super.update(message.itemId, commands)
				if (!item) break
				this.broadcast(<UpdateMessage>{ type: MESSAGE_TYPE.UPDATE, itemId: message.itemId, commands }, from)
			} break

			case MESSAGE_TYPE.DELETE: {
				const deleted = await super.delete(message.itemId)
				if (!deleted) break
				this.broadcastDelete(message.itemId, from)
			} break
		}
	}

	//#endregion


	//#region SEND

	/**
	 * Invia il messaggio a tutti i LISTENER dell'ITEM (`message.itemId`) tranne `exceptClientId`
	 */
	protected broadcast(message: Message, exceptClientId?: string): void {
		const listeners = this.listener.get(message.itemId)
		if (!listeners) return
		for (const listenerId of listeners) {
			if (listenerId === exceptClientId) continue
			this.sendMessageToClient(message, listenerId)
		}
	}

	/** Avvisa i LISTENER dell'eliminazione e poi li rimuove: l'ITEM non esiste più */
	private broadcastDelete(itemId: string, exceptClientId?: string): void {
		this.broadcast(<DeleteMessage>{ type: MESSAGE_TYPE.DELETE, itemId }, exceptClientId)
		this.removeAllListenersFromItem(itemId)
	}

	protected sendMessageToClient(message: Message, clientId: string): void {
		this.sendMessage({
			type: ENVELOPE_TYPE.TO_CLIENT,
			to: clientId,
			proxyId: this.id,
			message,
		})
	}

	//#endregion
}
