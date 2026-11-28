import type { RuntimeAction, RuntimeHotkeys } from './types'

export const RUNTIME_ACTIONS = ['tools', 'cargo', 'upright', 'teleport'] as const satisfies readonly RuntimeAction[]
const SHIFT = 0x100
const CTRL = 0x200
const ALT = 0x400

export const DEFAULT_HOTKEYS: Readonly<RuntimeHotkeys> = Object.freeze({
	tools: 0x24, cargo: SHIFT | 0x24, upright: CTRL | 0x24, teleport: 0x77
})

const namedKeys: Record<number, [key: string, label: string]> = {
	0x08: ['Backspace', 'Retroceso'], 0x09: ['Tab', 'Tab'], 0x0d: ['Enter', 'Intro'],
	0x20: [' ', 'Espacio'], 0x21: ['PageUp', 'Re Pág'], 0x22: ['PageDown', 'Av Pág'],
	0x23: ['End', 'Fin'], 0x24: ['Home', 'Inicio'], 0x25: ['ArrowLeft', '←'],
	0x26: ['ArrowUp', '↑'], 0x27: ['ArrowRight', '→'], 0x28: ['ArrowDown', '↓'],
	0x2d: ['Insert', 'Insert'], 0x2e: ['Delete', 'Supr']
}
const keyByName = new Map(Object.entries(namedKeys).map(([vk, [key]]) => [key, Number(vk)]))

export function isHotkey(value: unknown): value is number {
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 0x7ff) return false
	const key = value & 0xff
	return Object.hasOwn(namedKeys, key) || (key >= 0x30 && key <= 0x39) ||
		(key >= 0x41 && key <= 0x5a) || (key >= 0x60 && key <= 0x69) || (key >= 0x70 && key <= 0x87)
}

export function readHotkeys(value: unknown): RuntimeHotkeys | null {
	if (!value || typeof value !== 'object') return null
	const input = value as Partial<RuntimeHotkeys>
	const keys = RUNTIME_ACTIONS.map(action => input[action])
	if (!keys.every(isHotkey) || new Set(keys).size !== keys.length) return null
	return { tools: keys[0], cargo: keys[1], upright: keys[2], teleport: keys[3] }
}

export function hotkeyFromEvent(event: KeyboardEvent): number | undefined {
	if (event.metaKey || event.isComposing || event.getModifierState('AltGraph')) return undefined
	const numpad = /^Numpad([0-9])$/.exec(event.code)
	const digit = /^Digit([0-9])$/.exec(event.code)
	const fn = /^F([1-9]|1[0-9]|2[0-4])$/.exec(event.key)
	const key = numpad ? 0x60 + Number(numpad[1])
		: digit ? 0x30 + Number(digit[1])
			: fn ? 0x6f + Number(fn[1])
				: /^[a-z0-9]$/i.test(event.key) ? event.key.toUpperCase().charCodeAt(0)
					: keyByName.get(event.key)
	if (key === undefined) return undefined
	return key | (event.shiftKey ? SHIFT : 0) | (event.ctrlKey ? CTRL : 0) | (event.altKey ? ALT : 0)
}

export function hotkeyLabel(chord: number): string {
	const key = chord & 0xff
	const label = namedKeys[key]?.[1] ?? (key >= 0x70 ? `F${key - 0x6f}`
		: key >= 0x60 ? `Num ${key - 0x60}` : String.fromCharCode(key))
	return [chord & CTRL ? 'Ctrl' : '', chord & ALT ? 'Alt' : '', chord & SHIFT ? 'Mayús' : '', label]
		.filter(Boolean).join(' + ')
}
