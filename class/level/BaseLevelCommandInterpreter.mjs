import { TypedEmitter } from "tiny-typed-emitter"
/** @import {BaseLevel} from "./BaseLevel.mjs" */
/** @import {BasePlayer} from "../player/BasePlayer.mjs" */
/** @import {Vector3} from "../../types/arrayLikes.mjs" */
/** @import {ChangeRecord} from "./changeRecord/ChangeRecord.mjs" */

/** I contain data about an interactive question which includes the data type and a name. */
export class TypeQuestion {
	/**Create an instance of a {@link TypeQuestion}.
	 *
	 * @param {string} type
	 * @param {string} typeName
	 */
	constructor(type, typeName) {
		this.type = type
		this.typeName = typeName
	}
}
/**As an instance, I am initialized with a {@link BaseLevel}. I act on the level via commands provided by the {@link BasePlayer} or by other sources, such as {@link ChangeRecord} loading. I may be used interactively by a player. This causes the level to block writes to avoid potential conflict with input intended as responses to my interactive questions.
 *
 * @extends {TypedEmitter<{ parsingError: (player: BasePlayer, errorType: number) => void; typeQuestion: (typeQuestion: TypeQuestion) => void; commandExecuted: (commandName: string, actionBytes: number[]) => void }>}
 */
export class BaseLevelCommandInterpreter extends TypedEmitter {
	/**Create an instance of a {@link BaseLevelCommandInterpreter} for a {@link BaseLevel}.
	 *
	 * @param {BaseLevel} level - The {@link BaseLevel}.
	 */
	constructor(level) {
		super()
		this.level = level
		this.level.blocking = false
		this.level.loading = false
	}
	/**Interprets the given command as a string. My {@link level} will be used to get the names of available commands. I will attempt to fill out required data, but if I am missing data, I will start interactive questions for the missing bytes. When this happens, my level will be set as blocking, and block placements will be used for answering the questions.
	 *
	 * @param {string} command
	 * @param {BasePlayer | null} player
	 * @param {number[]} [actionBytes=[]] - The parameter bytes for the command. Default is `[]`
	 */
	interpretCommand(command = "cuboid 1", player = null, actionBytes = []) {
		// i.e: cuboid 1
		// consider: if the block set has names, user could refer to blocks by name and not just id.
		const commandClass = this.level.constructor.getCommandClassFromName(command)
		if (commandClass) {
			this.level.blocking = true
			this.currentCommand = new commandClass(this.level)
			this.currentCommandLayoutIndex = 0
			this.currentCommandActionBytes = actionBytes
			// parse command for bytes
			const splitCommand = command.split(" ").slice(1)
			if (splitCommand.length) {
				this.processCommandArguments(splitCommand, player)
			} else {
				this.inferCurrentCommand(player?.getInferredData(), player)
			}
		} else if (command) {
			return false
		}
		return true
	}
	/**@todo Yet to be documented.
	 *
	 * @param {object} [providedData]
	 * @param {number} providedData.block
	 * @param {Vector3} providedData.position
	 * @param {BasePlayer | null} player
	 * @throws {Error} If command has a type that this function cannot handle.
	 */
	inferCurrentCommand(providedData = null, player = null) {
		const currentType = this.currentCommand.layout[this.currentCommandLayoutIndex]
		if (currentType == null) return this.commitAction(player)
		if (currentType.startsWith("&")) {
			// TODO: infer byte type size: i.e: the zero element is a position, and would need three action bytes.
			this.currentCommandLayoutIndex++
			this.currentCommandActionBytes.push(0)
			return this.inferCurrentCommand(null, player)
		}
		const type = currentType.split(":")[0]

		if (type == "block") {
			if (providedData?.block != null) {
				this.currentCommandActionBytes.push(providedData.block)
				this.currentCommandLayoutIndex++
				this.inferCurrentCommand(null, player)
				return true
			} else {
				if (!this.level.loading) this.emit("typeQuestion", new TypeQuestion(type, currentType))
				return
			}
		}
		if (type == "position") {
			if (Array.isArray(providedData?.position) && providedData.position.length == 3) {
				this.currentCommandActionBytes.push(providedData.position[0])
				this.currentCommandActionBytes.push(providedData.position[1])
				this.currentCommandActionBytes.push(providedData.position[2])
				this.currentCommandLayoutIndex++
				this.inferCurrentCommand(null, player)
				return true
			} else {
				if (!this.level.loading) this.emit("typeQuestion", new TypeQuestion(type, currentType))
				return
			}
		}
		throw new Error(`Command needs ${currentType} but no handler for type was used.`)
	}
	/**@todo Yet to be documented.
	 *
	 * @param {string[]} splitCommand
	 * @param {BasePlayer} player
	 */
	processCommandArguments(splitCommand, player) {
		let currentIndex = 0
		const incrementIndex = (commandIndex = 1) => {
			this.currentCommandLayoutIndex++
			currentIndex += commandIndex
		}
		while (true) {
			const layoutElement = this.currentCommand.layout[this.currentCommandLayoutIndex]
			if (!layoutElement) break
			if (splitCommand[currentIndex] == null) break
			const type = layoutElement.split(":")[0].replace("&", "")
			if (type == "block") {
				let block
				if (splitCommand[currentIndex] == "hand") {
					block = player.heldBlock
					this.currentCommandActionBytes.push(block)
					incrementIndex()
					continue
				}
				block = parseInt(splitCommand[currentIndex])
				if (!BaseLevelCommandInterpreter.validateByte(block)) {
					this.emit("parsingError", player, BaseLevelCommandInterpreter.parsingErrors.invalidBlockId)
					break
				}
				this.currentCommandActionBytes.push(block)
				incrementIndex()
				continue
			} else if (type == "position") {
				let position = [0, 1, 2].map((index) => parseInt(splitCommand[currentIndex + index]))
				if (position.some((num) => !BaseLevelCommandInterpreter.validateByte(num))) {
					this.emit("parsingError", player, BaseLevelCommandInterpreter.parsingErrors.invalidPosition)
					break
				}
				if (!this.withinLevelBounds(position)) {
					this.emit("parsingError", player, BaseLevelCommandInterpreter.parsingErrors.positionOutBounds)
					break
				}
				this.currentCommandActionBytes.push(...position)
				incrementIndex(3)
				continue
			} else if (type == "enum") {
				const enumName = layoutElement.split(":")[1]
				const enumValue = splitCommand[currentIndex]
				const attemptByte = parseInt(enumValue)
				if (BaseLevelCommandInterpreter.validateByte(attemptByte) && this.currentCommand.enums[enumName][attemptByte]) {
					// input is an index
					this.currentCommandActionBytes.push(attemptByte)
					incrementIndex()
					continue
				}
				const index = this.currentCommand.enums[enumName].findIndex((value) => {
					// find index by enum name
					return value == enumValue
				})
				if (index == -1) break
				this.currentCommandActionBytes.push(index)
				incrementIndex()
				continue
			}
			break
		}
		this.inferCurrentCommand(null, player)
	}
	/** @todo Yet to be documented. */
	static parsingErrors = {
		invalidBlockId: 0,
		invalidPosition: 1,
		positionOutBounds: 2,
	}
	/**Executes the {@link currentCommand} with {@link currentCommandActionBytes} to my {@link level}.
	 *
	 * @param {BasePlayer | null} player
	 */
	commitAction(player = null) {
		const command = this.currentCommand
		const { requiresRefreshing } = command.action(this.currentCommandActionBytes)
		if (this.level.loading == false) {
			this.level.changeRecord.appendAction(true, this.currentCommandActionBytes, command.name)
			this.emit("commandExecuted", command.name, this.currentCommandActionBytes)
			if (requiresRefreshing) this.level.reload()
		}
		if (!this.level.changeRecord.draining && this.level.changeRecord.currentActionCount > 1024) {
			this.level.changeRecord.flushChanges()
		}
		if (player && player.repeatMode) {
			this.currentCommandLayoutIndex = 0
			this.currentCommandActionBytes = []
			// TODO: use of getInferredData is highly unethical
			this.inferCurrentCommand(player?.getInferredData(), player) // FIXME: possible infinite loop if no command layout exists. check for &
		} else {
			this.currentCommand = null
			this.level.blocking = false
		}
	}
	/** Perform cleanup by removing all listeners that I created. */
	dispose() {
		this.removeAllListeners()
	}
	/**Checks if the given {@link number} is a valid byte. Returns `false` if it isn't. Otherwise `true`.
	 *
	 * @param {number} number
	 * @returns {boolean}
	 */
	static validateByte(number) {
		if (isNaN(number)) return false
		if (number < 0) return false
		if (number > 255) return false
		return true
	}
}

export default BaseLevelCommandInterpreter
