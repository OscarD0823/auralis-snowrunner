import { publishInstanceFunction } from '@utilities/bridge/main'
import { di } from '@utilities/di/container'
import { RUNTIME_TOKEN } from '@utilities/di/main/tokens'

export function publishRuntime() {
	const getInstance = () => di.resolve(RUNTIME_TOKEN)
	publishInstanceFunction('Runtime', 'getStatus', getInstance)
	publishInstanceFunction('Runtime', 'connect', getInstance)
	publishInstanceFunction('Runtime', 'disconnect', getInstance)
	publishInstanceFunction('Runtime', 'setMenu', getInstance)
	publishInstanceFunction('Runtime', 'setMenuAnchor', getInstance)
	publishInstanceFunction('Runtime', 'setHotkeys', getInstance)
	publishInstanceFunction('Runtime', 'setAutoConnect', getInstance)
	publishInstanceFunction('Runtime', 'detectInstallation', getInstance)
	publishInstanceFunction('Runtime', 'getCargoStatus', getInstance)
	publishInstanceFunction('Runtime', 'prepareCargo', getInstance)
	publishInstanceFunction('Runtime', 'openCargo', getInstance)
	publishInstanceFunction('Runtime', 'upright', getInstance)
	publishInstanceFunction('Runtime', 'getWaypoints', getInstance)
	publishInstanceFunction('Runtime', 'teleportToWaypoint', getInstance)
}
