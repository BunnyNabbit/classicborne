import { EventEmitter } from "node:events"
/** @import {Client} from "classicborne-server-protocol/class/Client.mjs" */
/** @import {Drone} from "./Drone.mjs" */
/** @import {BasePlayer} from "../../player/BasePlayer.mjs" */

/**I replicate {@link Drone | drones} and their positions to a {@link BasePlayer | player's} client.
 *
 * @todo Document why I assign ID per client.
 *
 * @todo Document how I relate to a player.
 */
export class DroneTransmitter extends EventEmitter {
	/**Creates a new DroneTransmitter instance for a client.
	 *
	 * @param {Client} client - The client instance to use for sending data.
	 */
	constructor(client) {
		super()
		this.client = client
		// Validate required protocol extensions
		DroneTransmitter.validateClientExtensions(client)
		/**The {@link Drone | drones} I'm replicating.
		 *
		 * @type {Set<Drone>}
		 */
		this.drones = new Set()
		this.netIds = new Map()
		this.listeners = new Map()
	}
	/**Replicates a drone's position to the client.
	 *
	 * @param {Drone} drone
	 */
	updateDrone(drone) {
		// TODO: Relative positions, but the packet isn't implemented in classicborne-server-protocol
		const netId = this.netIds.get(drone)
		this.client.absolutePositionUpdate(netId, ...drone.position, ...drone.orientation)
	}
	/**Sends an entity model to the client.
	 *
	 * @param {Drone} drone - The drone to send.
	 */
	configureDrone(drone) {
		const netId = this.netIds.get(drone)
		this.client.extensions.get("ExtendedPlayerList").configureSpawn(netId, drone.ego.name, ...drone.position, ...drone.orientation, drone.ego.skin)
		// Set model scale
		this.client.extensions.get("EntityProperty").setEntityProperty(netId, 3, drone.ego.scale[0] * 1000) // X
		this.client.extensions.get("EntityProperty").setEntityProperty(netId, 4, drone.ego.scale[1] * 1000) // Y
		this.client.extensions.get("EntityProperty").setEntityProperty(netId, 5, drone.ego.scale[2] * 1000) // Z
	}
	/** Sends all drones as entities to the client. */
	resendDrones() {
		this.drones.forEach((drone) => {
			this.configureDrone(drone)
		})
	}
	/**Returns the drone with the specified net ID.
	 *
	 * @param {number} netId - The net ID of the drone to find.
	 * @returns {Drone | null} The drone with the specified net ID, or null if not found.
	 */
	getDroneByNetId(netId) {
		let resultDrone = null
		this.drones.forEach((drone) => {
			if (this.netIds.get(drone) == netId) resultDrone = drone
		})
		return resultDrone
	}
	/**Adds a {@link Drone} for transmitting and assign a client-specific net ID. Listens to the drone's position and destroy events.
	 *
	 * @param {Drone} drone - The drone to add.
	 * @returns {number} The net ID assigned to the drone.
	 * @throws {Error} If the total amount of listening drones exceed 127.
	 */
	addDrone(drone) {
		for (let i = 0; i < 127; i++) {
			if (!this.getDroneByNetId(i)) {
				const positionEvent = () => {
					this.updateDrone(drone)
				}
				const destroyEvent = () => {
					this.removeDrone(drone)
				}
				drone.on("position", positionEvent)
				drone.on("destroy", destroyEvent)
				this.listeners.set(drone, { position: positionEvent, destroy: destroyEvent })
				this.netIds.set(drone, i)
				this.drones.add(drone)
				this.configureDrone(drone)
				return i
			}
		}
		throw new Error("Unable to generate drone ID")
	}
	/**Removes a {@link Drone} from transmitting. destroys entity model, listen events and frees up its net ID.
	 *
	 * @param {Drone} drone - The drone to remove.
	 */
	removeDrone(drone) {
		const netId = this.netIds.get(drone)
		this.netIds.delete(drone)
		this.client.despawnPlayer(netId)
		this.drones.delete(drone)
		const listener = this.listeners.get(drone)
		this.listeners.delete(drone)
		drone.removeListener("position", listener.position)
		drone.removeListener("destroy", listener.destroy)
	}
	/** Removes all drones. */
	clearDrones() {
		this.drones.forEach((drone) => {
			this.removeDrone(drone)
		})
	}
	/**Validates that the client has the required protocol extensions for {@link DroneTransmitter}.
	 *
	 * @param {Client} client - The client instance to validate.
	 * @throws {Error} If a required extension is missing.
	 */
	static validateClientExtensions(client) {
		const requiredExtensions = ["ExtendedPlayerList", "EntityProperty"]
		for (const extension of requiredExtensions) {
			if (!client.extensions || !client.extensions.has(extension)) {
				throw new Error(`DroneTransmitter requires client to have protocol extension: ${extension}`)
			}
		}
	}
}

export default DroneTransmitter
