/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import hark from 'hark'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import SpeakingMonitor from './SpeakingMonitor.js'

vi.mock('hark', () => ({ default: vi.fn() }))

describe('SpeakingMonitor', () => {
	let monitor
	let events
	let harks

	const newTrack = (enabled = true) => ({ enabled, clone: () => ({ enabled, stop: vi.fn() }) })

	beforeEach(() => {
		vi.useFakeTimers()
		globalThis.MediaStream = class {}
		harks = []
		hark.mockImplementation(() => {
			const handlers = {}
			const instance = {
				on: (name, handler) => Object.assign(handlers, { [name]: handler }),
				stop: vi.fn(),
				emit: (name) => handlers[name](),
			}
			harks.push(instance)
			return instance
		})
		monitor = new SpeakingMonitor()
		events = []
		for (const name of ['speaking', 'stoppedSpeaking', 'speakingWhileMuted', 'stoppedSpeakingWhileMuted']) {
			monitor.on(name, () => events.push(name))
		}
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	test('reports the end of speaking after a second', () => {
		monitor._handleInputTrack('default', newTrack())
		harks[0].emit('speaking')
		harks[0].emit('stopped_speaking')
		expect(events).toEqual(['speaking'])
		vi.advanceTimersByTime(1000)
		expect(events).toEqual(['speaking', 'stoppedSpeaking'])
	})

	test('reports the end of speaking when the track is removed', () => {
		monitor._handleInputTrack('default', newTrack())
		harks[0].emit('speaking')
		monitor._handleInputTrack('default', null)
		expect(events).toEqual(['speaking', 'stoppedSpeaking'])
	})

	test('reports the end of speaking once when replaced by a muted track meanwhile', () => {
		monitor._handleInputTrack('default', newTrack())
		harks[0].emit('speaking')
		harks[0].emit('stopped_speaking')
		monitor._handleInputTrack('default', newTrack(false))
		vi.advanceTimersByTime(2000)
		expect(events).toEqual(['speaking', 'stoppedSpeaking'])
	})

	test('reports the end of speaking while muted when the track is removed', () => {
		monitor._handleInputTrack('default', newTrack(false))
		harks[0].emit('speaking')
		monitor._handleInputTrack('default', null)
		expect(events).toEqual(['speakingWhileMuted', 'stoppedSpeakingWhileMuted'])
	})

	test('reports nothing when the track is replaced in silence', () => {
		monitor._handleInputTrack('default', newTrack())
		monitor._handleInputTrack('default', newTrack())
		expect(events).toEqual([])
	})
})
