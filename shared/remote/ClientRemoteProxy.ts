import { ICrudProxy, ItemProxy } from "./CrudProxy.js"
import { DeleteMessage, Message, MESSAGE_TYPE, SaveMessage, SnapshotMessage, SubscribeMessage, UnsubscribeMessage, UpdateMessage } from "./Message.js"
import { RemoteProxy } from "./RemoteProxy.js"
import { Envelope, ENVELOPE_TYPE, RemoteTransport } from "./RemoteTransport.js"
import { JsonCommand } from "@shared/update.js"



/**
 * Il PROXY che vive sul CLIENT: replica in locale gli ITEM di un `ServerRemoteProxy`.
 *
 * - `load`, `loadAll` e `getItem` leggono solo i dati locali: gli ITEM arrivano dal server dopo `subscribe`
 * - `save`, `update` e `delete` sono "ottimistici": si applicano subito in locale e vengono inviati al server.
 *   Non c'è conferma né rollback: se il server rifiuta o perde il messaggio il locale resta divergente
 *   (per riallinearsi basta un nuovo `subscribe`, che riceve lo snapshot)
 * - i messaggi del server (`onMessage`) vengono applicati al PROXY locale
 */
export class ClientRemoteProxy<T extends ItemProxy> extends RemoteProxy<T> {

	constructor(
		id: string,
		/** identificativo di questo CLIENT, il server lo usa per indirizzare i messaggi */
		protected clientId: string,
		proxy?: ICrudProxy<T>,
		transport?: RemoteTransport,
	) {
		super(id, proxy, transport)
	}

	//#region SUBSCRIPTION

	/**
	 * Mi metto in ascolto su un ITEM del SERVER: ricevo lo snapshot attuale e poi tutti gli aggiornamenti
	 */
	public subscribe(itemId: string): this {
		this.sendMessageToServer(<SubscribeMessage>{ type: MESSAGE_TYPE.SUBSCRIBE, itemId })
		return this
	}

	/** Smetto di ricevere gli aggiornamenti dell'ITEM (resta nei dati locali) */
	public unsubscribe(itemId: string): this {
		this.sendMessageToServer(<UnsubscribeMessage>{ type: MESSAGE_TYPE.UNSUBSCRIBE, itemId })
		return this
	}

	//#endregion


	//#region CrudProxy: applica in locale e invia al server

	/**
	 * Se l'ITEM non ha `id` lo genero qui: server e locale devono usare lo stesso `id`
	 */
	override async save(item: T): Promise<T> {
		if (!item.id) item.id = crypto.randomUUID()
		const saved = await super.save(item)
		this.sendMessageToServer(<SaveMessage>{ type: MESSAGE_TYPE.SAVE, itemId: item.id, item })
		return saved
	}

	override async update(id: string, commands: JsonCommand[]): Promise<T | undefined> {
		const item = await super.update(id, commands)
		this.sendMessageToServer(<UpdateMessage>{ type: MESSAGE_TYPE.UPDATE, itemId: id, commands })
		return item
	}

	override async delete(id: string): Promise<boolean> {
		const deleted = await super.delete(id)
		this.sendMessageToServer(<DeleteMessage>{ type: MESSAGE_TYPE.DELETE, itemId: id })
		return deleted
	}

	//#endregion


	//#region RemoteProxy implementation

	/**
	 * Applica al PROXY locale un messaggio del server.
	 * Usa i metodi della classe base (`super`) per non rimandare al server quello che ha appena inviato
	 */
	override async onMessage(envelope: Envelope): Promise<void> {
		if (envelope.type != ENVELOPE_TYPE.TO_CLIENT || envelope.to != this.clientId || envelope.proxyId != this.id) return
		const message = envelope.message

		switch (message.type) {
			case MESSAGE_TYPE.SNAPSHOT:
			case MESSAGE_TYPE.SAVE: {
				const item = (message as SnapshotMessage | SaveMessage).item as T
				if (item) await super.save(item)
			} break
			case MESSAGE_TYPE.UPDATE: {
				await super.update(message.itemId, (message as UpdateMessage).commands)
			} break
			case MESSAGE_TYPE.DELETE: {
				await super.delete(message.itemId)
			} break
			default: {
				console.warn("Message type not supported", message.type)
			}
		}
	}

	protected sendMessageToServer(message: Message): void {
		this.sendMessage({
			type: ENVELOPE_TYPE.TO_SERVER,
			from: this.clientId,
			proxyId: this.id,
			message,
		})
	}

	//#endregion
}
