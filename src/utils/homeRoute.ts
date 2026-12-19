/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { RouteLocationRaw } from 'vue-router'

import pinia from '../stores/pinia.ts'
import { useTokenStore } from '../stores/token.ts'

/**
 * Where to go when the conversation being viewed goes away (deleted, left, no
 * longer accessible): back to the call, if it was only browsed during a call
 * ongoing in another conversation, or else the home page.
 *
 * @param token conversation that goes away
 */
export function getRouteAfterLeaving(token: string): RouteLocationRaw {
	const { activeCallToken } = useTokenStore(pinia)
	return activeCallToken && activeCallToken !== token
		? { name: 'conversation', params: { token: activeCallToken } }
		: { name: 'root' }
}
