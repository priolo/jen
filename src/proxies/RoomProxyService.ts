import { REPO_PATHS, SERVICE_PATHS } from "@/config.js"
import { ChatsWSService } from "@/routers/ChatsWSRoute.js"
import { ChatRepoProxy } from "@/services/chats/ChatRepoProxy.js"
import { ServiceBase } from "@priolo/julian"
import { CachedProxy } from "@shared/remote/CachedProxy.js"
import { CrudProxy } from "@shared/remote/CrudProxy.js"
import { RemoteProxy } from "@shared/remote/RemoteProxy.js"
import { RemoteTransport } from "@shared/remote/RemoteTransport.js"
import { ServerRemoteProxy } from "@shared/remote/ServerRemoteProxy.js"
import { ChatDTO } from "@shared/types/ChatDTO.js"
import { RoomDTO } from "@shared/types/RoomDTO.js"




export type RoomProxyServiceConf = Partial<RoomProxyService['stateDefault']>

/**
 * 
 */
export class RoomProxyService extends ServiceBase {

	get stateDefault() {
		return {
			...super.stateDefault,
			name: "room-proxy",
		}
	}

	declare state: typeof this.stateDefault

	proxy: CrudProxy<RoomDTO> = null

	protected override onInit(): Promise<void> {

		const chatsWS = this.nodeByPath<ChatsWSService>(SERVICE_PATHS.CHATS_WS)

		const transport: RemoteTransport = {
			sendMessage: envelop => chatsWS.chatSend.sendMessageToUser(envelop.to, envelop)
		}

		this.proxy = new ServerRemoteProxy<RoomDTO>(
			"rooms",
			new CachedProxy<RoomDTO>(
				new ChatRepoProxy(this, REPO_PATHS.ROOMS)
			),
			transport,
		)
		return super.onInit()
	}
}
