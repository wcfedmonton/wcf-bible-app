<script lang="ts">
	const { title, eventHandler, disabled = false } = $props();

	const rewrite = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="ml-2 text-extra_light_grey">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
        </svg>`;

	const trash = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="ml-2 text-extra_light_grey">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
        </svg>`;

	const publish = `
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="ml-2 text-extra_light_grey">
            <path d="M12 16V3m-5 5 5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"></path>
        </svg>`;

	const icons = { Rename: rewrite, Delete: trash, 'Publish set': publish };
</script>

<button
	{disabled}
	onclick={(e) => {
		eventHandler();
		e.stopPropagation();
	}}
	class="cursor-pointer w-full h-7.5 flex flex-row items-center gap-3 hover:bg-[#333333] disabled:cursor-default disabled:opacity-50"
>
	{@html icons[title as keyof typeof icons] ?? ''}

	<p class="text-extra_light_grey">{title}</p>
</button>
