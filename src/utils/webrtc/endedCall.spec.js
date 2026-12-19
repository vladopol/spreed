/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, expect, test, vi } from 'vitest'
import store from '../../store/index.js'
import pinia from '../../stores/pinia.ts'
import { useTokenStore } from '../../stores/token.ts'
import { callParticipantCollection, localCallParticipantModel } from './index.js'
import { initWebRtc } from './webrtc.js'

vi.mock('../sounds.js', () => ({
	Sounds: { playJoin: vi.fn(), playLeave: vi.fn() },
}))

const tokenStore = useTokenStore(pinia)

/** A signaling connection reduced to its events */
function createSignalingStub() {
	const handlers = {}
	return {
		settings: { stunservers: [], turnservers: [] },
		on: (name, handler) => (handlers[name] ??= []).push(handler),
		off: vi.fn(),
		emit: vi.fn(),
		hasFeature: () => false,
		getSessionId: () => 'own',
		getSendVideoIfAvailable: () => true,
		trigger: (name, ...args) => handlers[name]?.forEach((handler) => handler(...args)),
	}
}

afterEach(() => {
	tokenStore.activeCallToken = ''
	tokenStore.updateToken('')
})

test('a call ended for everyone is left, not the conversation browsed meanwhile', () => {
	const dispatch = vi.spyOn(store, 'dispatch').mockImplementation(() => {})
	const signaling = createSignalingStub()
	initWebRtc(signaling, callParticipantCollection, localCallParticipantModel)
	tokenStore.activeCallToken = 'call'
	tokenStore.updateToken('browsed')

	signaling.trigger('beforeJoinCall', 'call')
	signaling.trigger('usersChanged', [{ sessionId: 'own', inCall: 1 }])
	signaling.trigger('allUsersChangedInCallToDisconnected')

	expect(dispatch).toHaveBeenCalledWith('leaveCall', expect.objectContaining({ token: 'call' }))
})
