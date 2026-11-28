import { initMain, mainMethod } from '@bridge/renderer'
import type { IPublicRuntime } from './types'

@initMain()
export class Runtime implements IPublicRuntime {
	@mainMethod() getStatus!: IPublicRuntime['getStatus']
	@mainMethod() connect!: IPublicRuntime['connect']
	@mainMethod() disconnect!: IPublicRuntime['disconnect']
	@mainMethod() setMenu!: IPublicRuntime['setMenu']
	@mainMethod() setMenuAnchor!: IPublicRuntime['setMenuAnchor']
	@mainMethod() setHotkeys!: IPublicRuntime['setHotkeys']
	@mainMethod() setAutoConnect!: IPublicRuntime['setAutoConnect']
	@mainMethod() detectInstallation!: IPublicRuntime['detectInstallation']
	@mainMethod() getCargoStatus!: IPublicRuntime['getCargoStatus']
	@mainMethod() prepareCargo!: IPublicRuntime['prepareCargo']
	@mainMethod() openCargo!: IPublicRuntime['openCargo']
	@mainMethod() upright!: IPublicRuntime['upright']
	@mainMethod() getWaypoints!: IPublicRuntime['getWaypoints']
	@mainMethod() teleportToWaypoint!: IPublicRuntime['teleportToWaypoint']
}
