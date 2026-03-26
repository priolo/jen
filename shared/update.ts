
export enum TYPE_JSON_COMMAND {
	SET = "set",
	DELETE = "delete",
	UPDATE = "update",
}

export interface JsonCommand {
	type: TYPE_JSON_COMMAND
	path: string
	value?: any
}

export type Ref = { 
	parent: any, 
	key: string | number, 
	value: any 
}


/**
 * Applica un comando inplace a un oggetto JSON
 * esempi:
 * applyJsonCommand(json, { type: "set", path: "a.b.c", value: 42 }) => json.a.b.c = 42
 * applyJsonCommand([], { type: "delete", path: "a.b.c" }) => delete json.a.b.c
 * applyJsonCommand(json, { type: "update", path: "a.b", value: { d: 42 } }) => json.a.b = { ...json.a.b, d: 42 }
 */
export function applyJsonCommand(json: any, command: JsonCommand): any {

	const ref = getRef(json, command.path)

	switch (command.type) {
		case TYPE_JSON_COMMAND.SET:
			ref.parent[ref.key] = command.value
			break;
//case TYPE_JSON_COMMAND.ADD:
		
		case TYPE_JSON_COMMAND.DELETE:
			if (Number.isInteger(ref.key)) {
				ref.parent.splice(ref.key, 1)
			} else if (command.value != undefined && Array.isArray(ref.value)) {
				ref.parent[ref.key] = ref.value.filter((v: any) => v !== command.value)
			} else {
				delete ref.parent[ref.key]
			}
			break;

			// cambiare in UPDATE
		case TYPE_JSON_COMMAND.UPDATE:
			if (Array.isArray(ref.value)) {
				ref.value.push(command.value)
			} else {
				ref.parent[ref.key] = { ...ref.value, ...command.value }
			}
			break;
	}
}

/**
 * Matcha un path con un pattern, supporta wildcard * che matcha qualsiasi blocco, restituendo i blocchi wildcard in un array
 */
export function matchPath(path: string, pattern: string) {
	const pathBlocks = path.split(".")
	const patternBlocks = pattern.split(".")
	const res = []
	if ( pathBlocks.length != patternBlocks.length) return false
	for (let i = 0; i < patternBlocks.length; i++) {
		const pathBlock = pathBlocks[i]
		const patternBlock = patternBlocks[i]
		if (patternBlock === "*") {
			if (pathBlock.startsWith("{") && pathBlock.endsWith("}")) {
				res.push(JSON.parse(pathBlock))
			} else {
				res.push(pathBlock)
			}
			continue
		}
		if ( patternBlock != pathBlock) return null
	}
	return res
}


/** 
 * confronta deboolmente due oggetti, true se tutti i campi di conf sono presenti in value e con lo stesso valore 
 */
const isWeakly = (value: any, conf: any) => Object.keys(conf).every(key => key in value && value[key] === conf[key])

/**
 * resttuisce un riferimento al sotto-oggetto presente nel "json" specificato dal path
 * supporta array con indici dinamici o oggetti di ricerca
 * es:
 * getRef(json, "a.b.c") => { parent: json.a.b, key: "c", value: json.a.b.c }
 * getRef(json, "arr.1") => { parent: json.arr, key: 1, value: json.arr[1] }
 */
function getRef(json: any, path: string, noCreate?: boolean): Ref {
	const pathParts = path.split(".")

	let current: any = json
	for (let i = 0; i < pathParts.length - 1; i++) {
		const part = pathParts[i]
		const partNorm = normalizePath(current, part)
		if (partNorm == null || !(partNorm in current)) continue
		current = current[partNorm]
	}

	const lastPart = pathParts[pathParts.length - 1]
	const lastPartNorm = normalizePath(current, lastPart)
	return { parent: current, key: lastPartNorm, value: current[lastPartNorm] }
}

/**
 * Normalizza il path per supportare anche array con indici dinamici o oggetti di ricerca
 * es:
 * normalizePath(["a", "b", "c"], "1") => 1
 * normalizePath(["a", "b", "c"], "-1") => 2
 * normalizePath([{ id: 1, name: "pippo" }, { id: 2, name: "pappo" }, { id: 3, name: "pallo" }], '{"id":1}') => 0
 */
function normalizePath(value: any, path: string): string | number {
	if (Array.isArray(value)) {

		let index = Number.parseInt(path)
		if (!isNaN(index)) {
			if ( index == -1 ) return value.length + index
			return index
		}

		if (path.startsWith("{") && path.endsWith("}")) {
			const toFind = JSON.parse(path)
			index = value.findIndex((v) => isWeakly(v, toFind))
			return index
		}
	}
	return path
}




/**

const json = {
	name: "Jason",
	age: 30,
	mom: {
		name: "Jane",
		age: 55,
	},
	friends: ["Alice", "Bob", "Charlie"],
	docs: [
		{ id: 1, title: "primo" },
		{ id: 2, title: "secondo" },
		{ id: 3, title: "terzo" },
	]
}

const command: JsonCommand = {
	type: TYPE_JSON_COMMAND.DELETE,
	path: 'docs.0',
}

// const command: JsonCommand = {
// 	type: TYPE_JSON_COMMAND.SET,
// 	path: "friends.0",
// 	value: "Pippo",
// }

// const command: JsonCommand = {
// 	type: TYPE_JSON_COMMAND.MERGE,
// 	path: "friends",
// 	value: "Pippo",
// }

// const command: JsonCommand = {
// 	type: TYPE_JSON_COMMAND.SET,
// 	path: "mom.name",
// 	value: "Janet**",
// }

//console.log( normalizePath(["a", "b", "c"], "1") )
// console.log(normalizePath(
// 	[{ id: 1, name: "pippo" }, { id: 2, name: "pappo" }, { id: 3, name: "pallo" }],
// 	'{"id":1}'
// ))

const ref = getRef(json, command.path)
console.log(ref)
applyJsonCommand(json, command)
console.log(json)

*/