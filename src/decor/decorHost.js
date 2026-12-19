/**
 * Праздничное оформление Talk (серверное приложение talk_decor).
 *
 * При запуске клиент берёт с сервера календарь тем, выбирает тему по своей дате, скачивает пакет
 * (адрес с версией — кешируется навсегда), проверяет подпись Ed25519 встроенным открытым ключом и
 * запускает пакет. Без верной подписи пакет не исполняется. Смена темы:
 *   — по дате: проверка раз в 10 минут (полночь, границы расписания), без обращения к серверу;
 *   — по команде сервера: событие notify_push «talk_decor_update» → перечитать календарь;
 *   — запасной путь: при возвращении в окно, если календарь старше 6 часов.
 *
 * Теме передаётся host: params, reducedMotion, isDesktop, а также inCall и onCall(fn) — вход в звонок и выход из
 * него по хранилищу Talk (свои сессии в звонке), fn({ inCall }); onCall возвращает функцию отписки.
 */

import axios from '@nextcloud/axios'
import { generateOcsUrl } from '@nextcloud/router'
import { reactive } from 'vue'
import store from '../store/index.js'

// Открытый ключ подписи тем (Ed25519, 32 байта). Закрытый — только у владельца, не на сервере.
const PUBLIC_KEY = 'UvqF70gWsS9KikQcN8YTqdhEZVkMkJx/f3LSZ4kPVGw='
const PUSH_EVENT = 'talk_decor_update'
const LS_DISABLED = 'talk_decor:disabled'

export const decorState = reactive({
	available: false, // на сервере есть оформление (для переключателя в настройках)
	disabled: localStorage.getItem(LS_DISABLED) === '1',
	activeTheme: null, // id запущенной темы
	labels: /** @type {{ title?: string, description?: string }|null} */ (null), // подписи выключателя от сервера — на языке пользователя
})

let calendar = null
let calendarAt = 0
let running = null // { id, version, instance }
let started = false
let loading = null

const callListeners = new Set()
let inCall = false

/**
 * Звонок: есть ли у этого клиента своя сессия в звонке какого-либо чата (participantsStore.inCall).
 * Через хранилище, а не действия joinCall/leaveCall: так видно и завершение звонка модератором, и восстановление сессии.
 */
function watchCalls() {
	store.watch(
		(state) => Object.values(state.participantsStore?.inCall || {}).some((sessions) => sessions && Object.keys(sessions).length > 0),
		(value) => {
			inCall = value
			for (const fn of [...callListeners]) {
				try {
					fn({ inCall: value })
				} catch (e) {
					console.error('talk_decor: onCall', e)
				}
			}
		},
		{ immediate: true },
	)
}

const b64 = (s) => Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0))

/**
 * Активна ли дата «ММ-ДД» в интервале [from, to] включительно (через Новый год — тоже)
 *
 * @param md
 * @param from
 * @param to
 */
function inRange(md, from, to) {
	return from <= to ? (md >= from && md <= to) : (md >= from || md <= to)
}

/**
 *
 * @param cal
 */
function pickTheme(cal) {
	if (!cal || cal.mode === 'off' || decorState.disabled) {
		return null
	}
	const themes = cal.themes || []
	if (cal.mode === 'on') {
		return themes.find((t) => t.id === cal.forced) || null
	}
	const d = new Date()
	const md = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
	return themes.find((t) => t.enabled && inRange(md, t.from, t.to)) || null
}

/**
 *
 */
async function fetchCalendar() {
	const res = await axios.get(generateOcsUrl('apps/talk_decor/api/v1/calendar'))
	calendar = res.data.ocs.data
	calendarAt = Date.now()
	decorState.available = true
	decorState.labels = calendar.labels || null
	if (typeof calendar.userDisabled === 'boolean') {
		decorState.disabled = calendar.userDisabled
		localStorage.setItem(LS_DISABLED, calendar.userDisabled ? '1' : '0')
	}
}

/**
 *
 * @param theme
 */
async function verifiedModuleUrl(theme) {
	if (!crypto?.subtle) {
		throw new Error('WebCrypto недоступен')
	}
	const [js, sig] = await Promise.all([
		axios.get(theme.js, { responseType: 'arraybuffer' }),
		axios.get(theme.sig, { responseType: 'text' }),
	])
	const key = await crypto.subtle.importKey('raw', b64(PUBLIC_KEY), { name: 'Ed25519' }, false, ['verify'])
	const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, b64(String(sig.data)), js.data)
	if (!ok) {
		throw new Error('подпись пакета темы неверна — тема не запущена')
	}
	return URL.createObjectURL(new Blob([js.data], { type: 'text/javascript' }))
}

/**
 *
 */
function stopTheme() {
	if (running) {
		try {
			running.instance?.destroy?.()
		} catch (e) {
			console.error('talk_decor: destroy', e)
		}
		running = null
	}
	callListeners.clear()
	decorState.activeTheme = null
}

/** Темы запускаются по очереди: параллельные вызовы (команда сервера, таймер, выключатель) запустили бы две сразу */
let applying = Promise.resolve()
/**
 *
 */
function apply() {
	applying = applying.catch(() => {}).then(applyNow)
	return applying
}

/**
 *
 */
async function applyNow() {
	const theme = pickTheme(calendar)
	if (!theme) {
		stopTheme()
		return
	}
	const params = theme.params || {}
	const same = running && running.id === theme.id && running.version === theme.version
		&& JSON.stringify(running.params) === JSON.stringify(params)
	if (same) {
		return
	}
	stopTheme()
	const url = await verifiedModuleUrl(theme)
	try {
		const mod = await import(/* webpackIgnore: true */ /* @vite-ignore */ url)
		const instance = mod.default({
			params,
			reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
			isDesktop: typeof IS_DESKTOP !== 'undefined' && IS_DESKTOP,
			get inCall() {
				return inCall
			},
			onCall(fn) {
				callListeners.add(fn)
				return () => callListeners.delete(fn)
			},
		})
		running = { id: theme.id, version: theme.version, params, instance }
		decorState.activeTheme = theme.id
	} finally {
		URL.revokeObjectURL(url)
	}
}

/**
 *
 */
async function refresh() {
	if (loading) {
		return loading
	}
	loading = (async () => {
		try {
			await fetchCalendar()
			await apply()
		} catch (e) {
			if (e?.response?.status === 404) {
				decorState.available = false // приложения нет на сервере
			} else {
				console.warn('talk_decor:', e?.message || e)
			}
		} finally {
			loading = null
		}
	})()
	return loading
}

/**
 * Подписка на notify_push: та же библиотека в браузере (приложение уведомлений) и в десктопе держит общие window._notify_push_
 *
 * @param attempt
 */
function listenPush(attempt = 0) {
	const listeners = window._notify_push_listeners
	if (!listeners) {
		if (attempt < 30) {
			setTimeout(() => listenPush(attempt + 1), 2000)
		}
		return
	}
	(listeners[PUSH_EVENT] ||= []).push(() => refresh())
	if (window._notify_push_ready && window._notify_push_ws && typeof window._notify_push_ws.send === 'function') {
		window._notify_push_ws.send('listen ' + PUSH_EVENT)
	}
}

/** Запуск при старте Talk (App.vue → mounted) */
export function initDecor() {
	if (started) {
		return
	}
	started = true
	watchCalls()
	// календарь запрашивается всегда: в десктопе capabilities могут быть недоступны через @nextcloud/capabilities;
	// нет приложения на сервере — 404, оформление просто не включается
	refresh()
	listenPush()
	setInterval(() => apply().catch((e) => console.warn('talk_decor:', e?.message || e)), 10 * 60 * 1000)
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden && Date.now() - calendarAt > 6 * 3600 * 1000) {
			refresh()
		}
	})
}

/**
 * Личный переключатель из настроек Talk
 *
 * @param disabled
 */
export async function setDecorDisabled(disabled) {
	decorState.disabled = disabled
	localStorage.setItem(LS_DISABLED, disabled ? '1' : '0')
	await apply()
	await axios.put(generateOcsUrl('apps/talk_decor/api/v1/user'), { disabled })
}
