import type { VerseSet } from '$lib/utils';
import { error } from '@sveltejs/kit';
import {
	collaborationMode,
	localCollaboration,
	localCollaborationUrl
} from '$lib/server/localCollaboration';

export async function load({ fetch, cookies, url, setHeaders }) {
	const syncUrl = localCollaborationUrl(url);
	if (syncUrl) setHeaders({ 'cache-control': 'no-store' });
	if (syncUrl && url.searchParams.get('offline-shell') === '1') {
		return {
			data: [],
			collaboration: {
				url: syncUrl,
				account: '',
				drafts: [],
				offlineShell: true,
				unavailable: true
			}
		};
	}
	const { sub: userId } = JSON.parse(atob(cookies.get('idToken')!.split('.')[1]));
	const res = await fetch(`api/users/${userId}/sets`);
	if (!res.ok) error(502, 'Verse sets are temporarily unavailable.');
	const sets: VerseSet[] = await res.json();

	const local = await localCollaboration({ url, cookies });
	const drafts = await local?.list().catch(() => null);
	return {
		data: sets,
		atomicSetDeletion: collaborationMode(url) === 'hosted',
		collaborationPaused: drafts === 'paused',
		collaboration:
			local && drafts !== 'paused'
				? {
						url: local.url,
						account: local.owner,
						drafts: drafts ?? [],
						offlineShell: false,
						unavailable: drafts === null
					}
				: null
	};
}
