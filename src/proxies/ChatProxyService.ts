import { REPO_PATHS } from "@/config.js"
import { ChatRepoProxy } from "@/services/chats/ChatRepoProxy.js"
import { ServiceBase } from "@priolo/julian"
import { CachedProxy } from "@shared/remote/CachedProxy.js"
import { CrudProxy } from "@shared/remote/CrudProxy.js"
import { ChatDTO } from "@shared/types/ChatDTO.js"




export type ChatProxyServiceConf = Partial<ChatProxyService['stateDefault']>

/**
 * 
 */
export class ChatProxyService extends ServiceBase {

	get stateDefault() {
		return {
			...super.stateDefault,
			name: "chat-proxy",
		}
	}

	declare state: typeof this.stateDefault

	proxy: CrudProxy<ChatDTO> = null

	protected override onInit(): Promise<void> {
		this.proxy = new CachedProxy<ChatDTO>(
			new ChatRepoProxy(this, REPO_PATHS.CHATS)
		)
		return super.onInit()
	}

	public allUserChats(userId: number) {
		return this.proxy.loadAll({ 
			where: [
				{ accountId: userId }, 
				{ accountId: null }, 
				{ users: { id: userId } }
			] 
		})
	}
}
