import { Bus, RootService, typeorm } from "@priolo/julian";
import buildNodeConfig, { REPO_PATHS } from "../../config.js";
import { ChatRepo } from "../Chat.js";
import { FindManyOptions, In } from "typeorm";
import { seeding } from "../../startup/seeding.js";



describe("Free test fo DB", () => {

	let root: RootService

	beforeAll(async () => {
		const cnf = buildNodeConfig({ noWs: true, noLog: true, noHttp: true })
		root = await RootService.Start(cnf)
		await seeding(root)
	})

	afterAll(async () => {
		await RootService.Stop(root)
	})



	test("facciamo una prova a caso", async () => {

		const userId = "id-user-1"

		const chatsIds: ChatRepo[] = await new Bus(root, REPO_PATHS.CHATS).dispatch({
			type: typeorm.Actions.FIND,
			payload: <FindManyOptions<ChatRepo>>{
				select: { id: true },
				where: [
					{ accountId: userId },
					{ accountId: null },
					{ users: { id: userId } }
				],
			}
		})
		//if (!chatsIds || chatsIds.length == 0) return res.json([])
		const ids = chatsIds.map(chat => chat.id)

		// recupero le CHATS
		const chats: ChatRepo[] = await new Bus(root, REPO_PATHS.CHATS).dispatch({
			type: typeorm.Actions.FIND,
			payload: <FindManyOptions<ChatRepo>>{
				where: { id: In(ids) },
				relations: { users: true }
			}
		})

	}, 100000)

})