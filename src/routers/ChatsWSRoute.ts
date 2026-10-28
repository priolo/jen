import { REPO_PATHS } from "@/config.js"
import { AccountDTOFromAccountRepo } from '@/repository/Account.js'
// import { ChatsContext } from "@/services/chats/ChatsContext.js"
// import { ChatsManager } from "@/services/chats/ChatsManager.js"
// import { ChatsMessages } from "@/services/chats/ChatsMessage.js"
// import { ChatsSend } from "@/services/chats/ChatsSend.js"
// import { ChatsProxy } from "@shared/proxy/ChatsProxy.js"
import { RoomsProxy } from "@shared/proxy/RoomProxy.js"
import { ArrayDataProxy } from "@shared/remote/ArrayDataProxy.js"
import { CachedProxy } from "@shared/remote/CachedProxy.js"
import { Envelope, ENVELOPE_TYPE, RemoteTransport } from "@shared/remote/RemoteTransport.js"
import { Bus, typeorm, ws } from "@priolo/julian"
import { ACCOUNT_STATUS, AccountDTO } from '@shared/types/AccountDTO.js'
import { RoomDTO } from "@shared/types/RoomDTO.js"



export type ChatsWSConf = Partial<ChatsWSService['stateDefault']>

/**
 * GLOBAL: WebSocket service for managing prompt chat rooms
 * Contiene le CHAT-ROOMS ognuna di queste composta da piu' ROOMS e CLIENTs
 * in pratica è un servizio di CHAT multi-room e multi-agente 
 * gestisce prevalentemente i messaggi
 */
export class ChatsWSService extends ws.route {

	// chatsProxy: ChatsProxy
	roomsProxy: RoomsProxy
	// chatMessages: ChatsMessages
	// chatSend: ChatsSend
	// chatContext: ChatsContext

	constructor(name?: string, state?: any) {
		super(name, state)

		const transport: RemoteTransport = {
			sendMessage: (envelope: Envelope) => {
				const clients = this.getClients()?.filter(c => c?.id == envelope.to) ?? []
				for (const client of clients) {
					this.sendToClient(client, JSON.stringify(envelope))
				}
			}
		}

		// la CHAT tra utenti è una ROOM (main room): solo in memoria
		this.roomsProxy = new RoomsProxy(
			REPO_PATHS.ROOMS,
			new CachedProxy<RoomDTO>(new ArrayDataProxy<RoomDTO>()),
			transport,
		)
	}


	get stateDefault() {
		return {
			...super.stateDefault,
			name: "ws-chats",
		}
	}
	declare state: typeof this.stateDefault


	/**
	 * Chiamato sulla connessione di un nuovo client
	 */
	async onConnect(client: ws.IClient) {
		const userId = client.jwtPayload?.id

		// aggiorno i dati del ACCOUNT
		const accountRepo = await new Bus(this, REPO_PATHS.ACCOUNTS).dispatch({
			type: typeorm.Actions.GET_BY_ID,
			payload: userId
		})
		if (!accountRepo) throw new Error(`Account not found: ${userId}`)
		const account = AccountDTOFromAccountRepo(accountRepo)
		client.jwtPayload = {
			...client.jwtPayload,
			...account,
			status: ACCOUNT_STATUS.ONLINE,
		}

		super.onConnect(client)
	}

	async onDisconnect(client: ws.IClient) {
		const user = client.jwtPayload as AccountDTO

		// Se ci sono altri USER connessi con lo stesso ID, non faccio nulla
		const clients = this.getClients()?.filter(c => c?.jwtPayload?.id == user.id)
		if (clients && clients.length > 0) {
			return super.onDisconnect(client)
		}

		// rimuovo il client da tutte le ROOMs
		this.roomsProxy.removeListenerInAllItems(client.id)

		super.onDisconnect(client)
	}

	/**
	 * Handle incoming WebSocket messages
	 * [II] forse bisogna togliere gli await, ma per ora lascio così
	 */
	async onMessage(client: ws.IClient, message: string) {
		let envelope: Envelope
		try {
			envelope = JSON.parse(message)
		} catch {
			return
		}
		if (!envelope?.message) return

		// il mittente è sempre il client della connessione (non fidarsi del payload)
		envelope.type = ENVELOPE_TYPE.TO_SERVER
		envelope.from = client.id

		try {
			await this.roomsProxy.onMessage(envelope)
		} catch (error) {
			console.error("ChatsWSService.onMessage", error)
		}
	}

}
