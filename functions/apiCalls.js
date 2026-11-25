const TIMEOUT_MS = 10000;

const ok = (data) => ({ success: true, data });
const fail = (error) => ({ success: false, error });

function notFoundMessage(url, apiName) {
    if (apiName === "Mojang") {
        return `Could not find a Minecraft account with the name **${decodeURIComponent(url.split("/").pop())}**.`;
    }

    if (url.includes("/guild/uuid/")) return "That Wynncraft guild no longer exists.";

    const prefix = url.match(/\/guild\/prefix\/([^/?]+)/);
    if (prefix) return `Could not find a Wynncraft guild with the prefix **${decodeURIComponent(prefix[1])}**.`;

    const guild = url.match(/\/guild\/([^/?]+)/);
    if (guild) return `Could not find a Wynncraft guild named **${decodeURIComponent(guild[1])}**.`;

    const player = url.match(/\/player\/([^/?]+)/);
    if (player) return `Could not find a Wynncraft player named **${decodeURIComponent(player[1])}**.`;

    return `The ${apiName} API could not find what was requested.`;
}

async function fetchApi(url, apiName) {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });

        if (response.status === 404) return fail(notFoundMessage(url, apiName));

        if (response.status === 429) {
            const resetTime = response.headers.get("RateLimit-Reset") || "60";
            return fail(`Rate-limited by the ${apiName} API. Please try again in **${resetTime} seconds**.`);
        }

        if (!response.ok && response.status !== 300) {
            return fail(`The ${apiName} API returned a bad response (HTTP ${response.status}). It might be down.`);
        }

        return ok(await response.json());
    } catch (error) {
        if (error.name === "TimeoutError" || error.cause?.code === "UND_ERR_CONNECT_TIMEOUT") {
            return fail(`The ${apiName} API took too long to respond and timed out. Please try again later.`);
        }

        console.error(`Error while fetching ${apiName} API:`, error);
        return fail(`An unexpected internal error occurred while connecting to ${apiName} API.`);
    }
}

module.exports = {
    async fetchWynncraft(endpoint) {
        return await fetchApi(`https://api.wynncraft.com/v3${endpoint}`, "Wynncraft");
    },
    async fetchMojang(username) {
        return await fetchApi(`https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(username)}`, "Mojang");
    },
};
