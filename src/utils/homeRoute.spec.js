/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { afterEach, expect, test } from 'vitest'
import pinia from '../stores/pinia.ts'
import { useTokenStore } from '../stores/token.ts'
import { getRouteAfterLeaving } from './homeRoute.ts'

const tokenStore = useTokenStore(pinia)

afterEach(() => {
	tokenStore.activeCallToken = ''
})

test.each([
	['', { name: 'root' }],
	['viewed', { name: 'root' }],
	['call', { name: 'conversation', params: { token: 'call' } }],
])('leaving a conversation with the call in "%s"', (activeCallToken, route) => {
	tokenStore.activeCallToken = activeCallToken
	expect(getRouteAfterLeaving('viewed')).toEqual(route)
})
