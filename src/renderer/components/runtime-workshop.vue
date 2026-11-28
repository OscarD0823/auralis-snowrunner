<template>
  <button
    class="runtime-button"
    :class="{ 'runtime-button--ready': connected }"
    type="button"
    :title="status.message"
    aria-label="Partida en vivo"
    data-runtime-open
    @click="opened = true"
  >
    <span class="runtime-dot" />
    <span>Partida en vivo</span>
  </button>
  <Drawer
    v-model:open="opened"
    title="Partida en vivo"
    :width="520"
    class="runtime-drawer"
  >
    <section
      class="runtime-status"
      aria-live="polite"
      data-runtime-status
    >
      <span
        class="runtime-dot"
        :class="{ 'runtime-dot--ready': connected }"
      />
      <div>
        <strong>{{ statusLabel }}</strong>
        <p>{{ status.message }}</p>
        <small v-if="status.game">{{ status.game.version || 'SnowRunner' }} · PID {{ status.game.pid }}</small>
      </div>
    </section>

    <label class="runtime-automatic">
      <input
        type="checkbox"
        :checked="status.autoConnect"
        :disabled="busy"
        @change="setAutomatic"
      >
      Conectar automáticamente al abrir SnowRunner
    </label>
    <p class="runtime-intro">
      Abre tu partida y selecciona un camión en el mapa. Pulsa <kbd>{{ shortcut('tools') }}</kbd> para mostrar u ocultar sus herramientas.
    </p>

    <details class="runtime-shortcuts">
      <summary>Atajos del juego</summary>
      <div v-for="action in RUNTIME_ACTIONS" :key="action" class="runtime-shortcut">
        <span>{{ actionNames[action] }}</span>
        <button
          type="button"
          class="runtime-key"
          :disabled="busy"
          :aria-label="`Cambiar atajo de ${actionNames[action]}`"
          :data-runtime-hotkey="action"
          @click="recording = action; shortcutMessage = ''"
          @blur="recording === action && (recording = null)"
          @keydown="captureHotkey(action, $event)"
        >
          {{ recording === action ? 'Pulsa una combinación' : hotkeyLabel(status.hotkeys[action]) }}
        </button>
      </div>
      <p v-if="shortcutMessage" class="runtime-error" role="alert">{{ shortcutMessage }}</p>
      <Button :disabled="busy" size="small" @click="run(() => runtime.setHotkeys({ ...DEFAULT_HOTKEYS }))">
        Restablecer atajos
      </Button>
    </details>

    <div class="runtime-actions">
      <Button
        type="primary"
        :disabled="!connected"
        :loading="busy"
        data-runtime-menu
        @click="run(() => runtime.setMenu(!status.menuEnabled))"
      >
        {{ status.menuEnabled ? 'Ocultar herramientas' : 'Abrir herramientas en el juego' }}
      </Button>
      <Button
        v-if="!connected"
        :disabled="!status.game || busy || !status.helperAvailable"
        @click="run(() => runtime.connect())"
      >
        Conectar
      </Button>
      <Button
        v-else
        :disabled="busy"
        @click="run(() => runtime.disconnect())"
      >
        Desconectar
      </Button>
    </div>
    <label
      v-if="status.menuAnchorAvailable || !connected"
      class="runtime-position"
    >
      Posición de Herramientas
      <select
        :value="status.menuAnchor"
        :disabled="busy"
        data-runtime-anchor
        @change="setAnchor"
      >
        <option value="above-handbrake">Sobre el freno de mano</option>
        <option value="left">Arriba a la izquierda</option>
        <option value="center">Arriba en el centro</option>
        <option value="right">Arriba a la derecha</option>
      </select>
    </label>
    <p
      v-if="error"
      role="alert"
      class="runtime-error"
    >
      {{ error }}
    </p>

    <div class="runtime-feature">
      <ToolOutlined />
      <div><h3>Reparar y repostar gratis</h3><p>En HERRAMIENTAS, pulsa <strong>Reparar y repostar</strong>. El servicio se realiza donde esté tu vehículo, sin ir a una estación.</p></div>
    </div>
    <div class="runtime-feature">
      <ContainerOutlined />
      <div>
        <h3>Cargar mercancía en el mapa</h3>
        <template v-if="cargo.phase === 'installed'">
          <p>Pulsa <kbd>{{ shortcut('cargo') }}</kbd> en tu campaña individual. Elige la mercancía y el destino en la ventana del juego. Engancha primero un remolque compatible si quieres cargarlo.</p>
          <Button class="runtime-cargo-button" :disabled="!connected || !status.cargoShortcut || busy" data-runtime-cargo @click="run(() => runtime.openCargo())">
            Abrir Cargas en el juego
          </Button>
        </template>
        <template v-else>
          <p>{{ cargo.message }}</p>
          <Button v-if="cargo.phase === 'available'" class="runtime-cargo-button" :disabled="!!status.game || busy" @click="prepareCargo">
            Preparar Cargas
          </Button>
        </template>
      </div>
    </div>
    <div class="runtime-feature">
      <EnvironmentOutlined />
      <div class="runtime-navigation">
        <h3>Mover el camión</h3>
        <p>Endereza el camión donde está con <kbd>{{ shortcut('upright') }}</kbd> o desde Studio.</p>
        <Button
          :disabled="!canMove || busy"
          class="runtime-cargo-button"
          data-runtime-upright
          @click="run(async () => { movementMessage = await runtime.upright() })"
        >
          Enderezar camión
        </Button>
        <p class="runtime-route-intro">
          Marca un punto despejado en el mapa y espera al autoguardado.
          <template v-if="status.inGameTeleportAvailable || !connected">
            Vuelve al camión y pulsa <kbd>{{ shortcut('teleport') }}</kbd> para elegir el destino dentro de SnowRunner.
          </template>
        </p>
        <div class="runtime-route-actions">
          <Button :disabled="!canMove || busy" data-runtime-read-route @click="loadRoute">
            Leer ruta
          </Button>
          <select
            v-if="waypoints.length"
            v-model="selectedWaypoint"
            aria-label="Destino del teletransporte"
            :disabled="!canMove || busy"
            data-runtime-waypoint
          >
            <option value="" disabled>Elige un punto</option>
            <option v-for="point in waypoints" :key="point.id" :value="point.id">
              Punto {{ point.number }} · {{ point.distance }} m
            </option>
          </select>
          <Button
            v-if="waypoints.length"
            type="primary"
            :disabled="!canMove || busy || !selectedWaypoint"
            data-runtime-teleport
            @click="teleport"
          >
            Teletransportar
          </Button>
        </div>
        <p v-if="movementMessage" class="runtime-movement-message" role="status" data-runtime-movement>
          {{ movementMessage }}
        </p>
      </div>
    </div>
    <p class="runtime-footnote">
      Usa estas herramientas en tu campaña individual. Los cambios de vehículos y carga los guarda SnowRunner con la partida.
    </p>

    <details class="runtime-details">
      <summary>Detalles de conexión</summary>
      <p v-if="status.game?.executablePath">
        {{ status.game.executablePath }}
      </p>
      <pre>{{ status.diagnostics || 'El diagnóstico aparecerá cuando se conecte el juego.' }}</pre>
    </details>
  </Drawer>
</template>

<script setup lang="ts">
import { ContainerOutlined, EnvironmentOutlined, ToolOutlined } from '@ant-design/icons-vue'
import { DEFAULT_HOTKEYS, hotkeyFromEvent, hotkeyLabel, RUNTIME_ACTIONS } from '@modules/runtime/hotkeys'
import { DEFAULT_MENU_ANCHOR } from '@modules/runtime/types'
import type { CargoStatus, MenuAnchor, RouteWaypoint, RuntimeAction, RuntimeStatus } from '@modules/runtime/types'
import { di } from '@utilities/di/container'
import { RUNTIME_TOKEN } from '@utilities/di/renderer/tokens'
import { Button, Drawer } from 'ant-design-vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

const runtime = di.resolve(RUNTIME_TOKEN)
const opened = ref(false)
const busy = ref(false)
const error = ref('')
const status = ref<RuntimeStatus>({
	phase: 'waiting', game: null, menuEnabled: false, cargoShortcut: false, autoConnect: true,
	menuAnchor: DEFAULT_MENU_ANCHOR, menuAnchorAvailable: false, vehicleActionsAvailable: false,
	hotkeys: { ...DEFAULT_HOTKEYS }, hotkeysAvailable: false, inGameTeleportAvailable: false,
	helperAvailable: false, message: 'Buscando SnowRunner…', diagnostics: ''
})
const cargo = ref<CargoStatus>({ phase: 'unavailable', message: 'Comprobando Cargas…' })
const connected = computed(() => status.value.phase === 'ready')
const canMove = computed(() => connected.value && status.value.vehicleActionsAvailable)
const waypoints = ref<RouteWaypoint[]>([])
const selectedWaypoint = ref('')
const movementMessage = ref('')
const recording = ref<RuntimeAction | null>(null)
const shortcutMessage = ref('')
const actionNames: Record<RuntimeAction, string> = { tools: 'Herramientas', cargo: 'Cargas', upright: 'Enderezar', teleport: 'Teletransporte' }
const statusLabel = computed(() => ({ waiting: 'Esperando el juego', detected: 'Juego detectado', connecting: 'Conectando…', scanning: 'Comprobando compatibilidad…', ready: 'SnowRunner conectado', disconnected: 'Desconectado', unsupported: 'Versión sin soporte', error: 'Revisar conexión' })[status.value.phase])
let timer: ReturnType<typeof setTimeout> | undefined
let mounted = false

async function poll() {
	try {
		if (!busy.value) {
			status.value = await runtime.getStatus()
			if (opened.value) cargo.value = await runtime.getCargoStatus()
		}
	} catch (cause) { error.value = String(cause) }
	if (mounted) timer = setTimeout(poll, 2000)
}

async function run(action: () => Promise<RuntimeStatus | void>) {
	if (busy.value) return
	busy.value = true
	error.value = ''
	try {
		const updated = await action()
		if (updated) status.value = updated
	} catch (cause) {
		error.value = cause instanceof Error ? cause.message : String(cause)
		status.value = await runtime.getStatus().catch(() => status.value)
	} finally { busy.value = false }
}

function setAutomatic(event: Event) { void run(() => runtime.setAutoConnect((event.target as HTMLInputElement).checked)) }
function setAnchor(event: Event) { void run(() => runtime.setMenuAnchor((event.target as HTMLSelectElement).value as MenuAnchor)) }
function shortcut(action: RuntimeAction) {
	return hotkeyLabel(!connected.value || status.value.hotkeysAvailable ? status.value.hotkeys[action] : DEFAULT_HOTKEYS[action])
}
function captureHotkey(action: RuntimeAction, event: KeyboardEvent) {
	if (recording.value !== action || event.repeat) return
	event.preventDefault()
	event.stopPropagation()
	if (event.key === 'Escape') { recording.value = null; return }
	if (['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(event.key)) return
	const chord = hotkeyFromEvent(event)
	if (chord === undefined) {
		shortcutMessage.value = 'Elige una letra, número, tecla de función o tecla de navegación.'
		return
	}
	const other = RUNTIME_ACTIONS.find(key => key !== action && status.value.hotkeys[key] === chord)
	if (other) { shortcutMessage.value = `Ese atajo ya se usa para ${actionNames[other]}.`; return }
	recording.value = null
	shortcutMessage.value = ''
	void run(() => runtime.setHotkeys({ ...status.value.hotkeys, [action]: chord }))
}
function loadRoute() {
	void run(async () => {
		movementMessage.value = ''
		waypoints.value = []
		selectedWaypoint.value = ''
		waypoints.value = await runtime.getWaypoints()
		if (!waypoints.value.length) movementMessage.value = 'No hay puntos guardados en este mapa. Marca uno en SnowRunner y espera al autoguardado.'
	})
}
function teleport() {
	void run(async () => {
		movementMessage.value = ''
		movementMessage.value = await runtime.teleportToWaypoint(selectedWaypoint.value)
		waypoints.value = await runtime.getWaypoints().catch(() => [])
		selectedWaypoint.value = ''
	})
}
function prepareCargo() {
	void run(async () => {
		cargo.value = await runtime.prepareCargo()
		return runtime.getStatus()
	})
}
watch(opened, async (visible) => {
	if (visible) {
		try { cargo.value = await runtime.getCargoStatus() } catch (cause) { error.value = String(cause) }
	}
})
watch([() => status.value.game?.pid, canMove], () => {
	waypoints.value = []
	selectedWaypoint.value = ''
	movementMessage.value = ''
})
onMounted(() => { mounted = true; void poll() })
onUnmounted(() => { mounted = false; clearTimeout(timer) })
</script>

<style lang="scss">
.runtime-button { display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px; border: 1px solid #496674; border-radius: 6px; color: #cedce3; background: #142b39; cursor: pointer; white-space: nowrap; font: inherit; font-size: 12px; }
.runtime-button:hover, .runtime-button:focus-visible { border-color: #95dce4; color: #fff; }
.runtime-button--ready { color: #b5f0cf; border-color: #4c8b70; }
.runtime-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: #a2acb5; }
.runtime-button--ready .runtime-dot, .runtime-dot--ready { background: #71dba4; box-shadow: 0 0 8px #71dba440; }
.runtime-drawer {
	color: #ecf5f7;
	background: #112737;
	.ant-drawer-content-wrapper { max-width: 100vw; }
	.ant-drawer-body { padding: 24px; color: #ecf5f7; }
	p { line-height: 1.6; }
	.runtime-status { display: flex; align-items: flex-start; gap: 12px; padding: 16px; border: 1px solid #496674; border-radius: 8px; background: #132b39; }
	.runtime-status .runtime-dot { margin-top: 7px; }
	.runtime-status p { margin: 5px 0; }
	.runtime-status small, .runtime-footnote { color: #b0c2cc; }
	.runtime-automatic { display: flex; gap: 10px; align-items: center; margin: 22px 0 16px; cursor: pointer; }
	.runtime-automatic input { accent-color: #95dce4; width: 17px; height: 17px; }
	.runtime-intro { margin-bottom: 18px; }
	kbd { padding: 2px 6px; border: 1px solid #617b89; border-radius: 4px; white-space: nowrap; font: inherit; }
	.runtime-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
	.runtime-position { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 20px; }
	.runtime-shortcuts { margin: 0 0 22px; padding: 10px 12px; border: 1px solid #496674; border-radius: 6px; }
	.runtime-shortcuts summary { cursor: pointer; }
	.runtime-shortcuts .ant-btn { margin-top: 10px; }
	.runtime-shortcut { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
	.runtime-key { color: #ecf5f7; background: #163548; border: 1px solid #617b89; border-radius: 5px; padding: 4px 9px; font: inherit; cursor: pointer; }
	.runtime-key:hover, .runtime-key:focus-visible { border-color: #95dce4; }
	select { min-height: 32px; padding: 4px 10px; border: 1px solid #617b89; border-radius: 6px; color: #ecf5f7; background: #132b39; font: inherit; }
	select:focus-visible { outline: 2px solid #95dce4; }
	.runtime-feature { display: flex; gap: 15px; border-top: 1px solid #344e5e; padding: 20px 0; }
	.runtime-feature > .anticon { font-size: 24px; color: #95dce4; margin-top: 3px; }
	.runtime-feature h3 { margin: 0 0 6px; font-size: 16px; color: #ecf5f7; }
	.runtime-feature p { margin: 0; color: #cedce3; }
	.runtime-cargo-button { margin-top: 12px; }
	.runtime-navigation { min-width: 0; }
	.runtime-navigation .runtime-route-intro { margin-top: 14px; }
	.runtime-route-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
	.runtime-navigation .runtime-movement-message { margin-top: 10px; color: #b5f0cf; }
	.runtime-error { color: #ffac9d; }
	.runtime-footnote { font-size: 12px; }
	.runtime-details { margin-top: 24px; font-size: 12px; color: #b0c2cc; }
	.runtime-details summary { cursor: pointer; }
	.runtime-details p { overflow-wrap: anywhere; }
	.runtime-details pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11px; }
}
@media (max-width: 1050px) { .runtime-button > span:last-child { display: none; } .runtime-button { padding: 10px; } }
</style>
