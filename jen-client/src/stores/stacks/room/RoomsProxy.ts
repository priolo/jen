import { RoomDTO } from "@shared/types/RoomDTO";
import authSo from "../auth/repo";
import { RemoteTransport } from "@shared/remote/RemoteTransport";
import { ClientRemoteProxy } from "@shared/remote/ClientRemoteProxy";
import { ArrayDataProxy } from "@shared/remote/ArrayDataProxy";
import { EmitterProxy } from "@shared/remote/EmitterProxy";
import { wsConnection } from "@/plugins/session/wsConnection";




export const RoomsRemote = new ClientRemoteProxy<RoomDTO>(
	"rooms",
	authSo.state.user?.id,
	new EmitterProxy(new ArrayDataProxy([])),
)

const transport: RemoteTransport = {
	sendMessage(envelop) {
		wsConnection.send(JSON.stringify(envelop))
	}
}
RoomsRemote.setTransport(transport)

wsConnection.emitter.on("message", (e) => {
	const message = JSON.parse(e.payload)
	RoomsRemote.onMessage(message)
})