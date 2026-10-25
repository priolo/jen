import { CrudProxy, ICrudProxy, ItemProxy } from "./CrudProxy.js"
import { Envelope, RemoteTransport } from "./RemoteTransport.js"

export type { ItemProxy }



/**
 * Base dei PROXY che comunicano attraverso un `RemoteTransport`.
 * Un `ServerRemoteProxy` e i suoi `ClientRemoteProxy` si trovano tramite lo stesso `id`
 * (identifica la "collezione" di ITEM, es. "rooms").
 */
export abstract class RemoteProxy<T extends ItemProxy> extends CrudProxy<T> {

	constructor(
		protected id: string,
		proxy?: ICrudProxy<T>,
		protected transport?: RemoteTransport,
	) {
		super(proxy)
	}

	/**
	 * Invia un envelope tramite il RemoteTransport associato a questo proxy
	 */
	protected sendMessage(envelope: Envelope): void | Promise<void> {
		return this.transport?.sendMessage(envelope)
	}

	/**
	 * Il transport consegna a questo PROXY un envelope ricevuto.
	 * Gli envelope non destinati a questo PROXY (altro `proxyId`, altro destinatario, direzione sbagliata) vengono ignorati
	 */
	public abstract onMessage(envelope: Envelope): Promise<void>

	setTransport(transport: RemoteTransport): void {
		this.transport = transport
	}

	getTransport(): RemoteTransport | undefined {
		return this.transport
	}

	/** Da chiamare quando il transport si connette. Le sottoclassi possono sovrascriverlo */
	onConnect(): void | Promise<void> { }

	/** Da chiamare quando il transport si disconnette. Le sottoclassi possono sovrascriverlo */
	onDisconnect(): void | Promise<void> { }
}
