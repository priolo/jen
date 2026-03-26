import { ItemProxy } from "@shared/remote/RemoteProxy.js"
import { applyJsonCommand, JsonCommand } from "../../../shared/update.js"
import { CrudProxy, ICrudProxy } from "../../../shared/remote/CrudProxy.js"
import { Bus, ServiceBase, typeorm } from "@priolo/julian"
import { FindManyOptions, FindOneOptions } from "typeorm"
import { ChatDTO } from "@shared/types/ChatDTO.js"



export class ChatRepoProxy extends CrudProxy<ChatDTO> {

    constructor(
        protected node: ServiceBase,
        protected repo: string,
        protected proxy?: ICrudProxy<ChatDTO>,
    ) {
        super(proxy)
    }



    async load(id: string): Promise<ChatDTO> {
        return await new Bus(this.node, this.repo).dispatch({
            type: typeorm.Actions.FIND_ONE,
            payload: <FindOneOptions<ChatDTO>>{
                where: { id },
                relations: {
                    users: true,
                    rooms: {
                        agents: true
                    }
                }
            }
        })
    }

    async loadAll(filter?: Partial<ChatDTO>): Promise<ChatDTO[]> {
        return await new Bus(this.node, this.repo).dispatch({
            type: typeorm.Actions.FIND,
            payload: <FindManyOptions<ChatDTO>>{
                select: { id: true },
                where: [
                    { accountId: userJwt.id },
                    { accountId: null },
                    { users: { id: userJwt.id } }
                ],
            }
        })
    }

    // --- WRITE ---

    async save(item: ChatDTO): Promise<ChatDTO> {
        return new Bus(this.node, this.repo).dispatch({
            type: typeorm.Actions.SAVE,
            payload: item,
        })
    }

    async update(id: string, commands: JsonCommand[], parent?: ICrudProxy<ChatDTO>): Promise<ChatDTO> {
        let item = parent.getItem(id)
        if (!!item) {
            return this.save(item)
        }
        item = await this.load(id)
        if (!item) return null
        for (const cmd of commands) applyJsonCommand(item, cmd)
        return this.save(item)
    }

    async delete(id: string): Promise<boolean> {
        await new Bus(this.node, this.repo).dispatch({
            type: typeorm.Actions.DELETE,
            payload: id
        })
        return true
    }

}