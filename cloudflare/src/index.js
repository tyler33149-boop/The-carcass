// Front door for Carcass on Cloudflare. One container runs the whole app; this Worker
// starts it on demand, waits until it answers /health, and forwards every request to it.
import { DurableObject } from "cloudflare:workers";

const PORT = 8787; // the port the Dockerfile's uvicorn listens on
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000; // the cron below pings well inside this

// Settings handed to the app inside the container. Unset ones are left out.
const PASS_THROUGH = [
	"ANTHROPIC_API_KEY",
	"CARCASS_OWNER_TOKEN",
	"CARCASS_OPEN_SIGNUP",
	"CARCASS_PUBLIC_URL",
	"CARCASS_MARKUP",
	"CARCASS_DAILY_CAP_USD",
	"CARCASS_PLATFORM_CAP_USD",
	"CARCASS_SIGNUP_CREDITS",
	"CARCASS_BACKUP_BUCKET",
	"R2_ACCOUNT_ID",
	"R2_ACCESS_KEY_ID",
	"R2_SECRET_ACCESS_KEY",
	"STRIPE_SECRET_KEY",
	"STRIPE_WEBHOOK_SECRET",
];

export class Carcass extends DurableObject {
	starting;

	constructor(ctx, env) {
		super(ctx, env);
		const container = ctx.container;
		if (container?.running) {
			void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
		}
	}

	async fetch(request) {
		const url = new URL(request.url);
		// Remember the public address so Stripe can send buyers back here.
		if (url.hostname !== "carcass") {
			const known = await this.ctx.storage.get("origin");
			if (known !== url.origin) await this.ctx.storage.put("origin", url.origin);
		}

		this.starting ??= this.startAndWaitForPort().finally(() => {
			this.starting = undefined;
		});
		await this.starting;

		url.protocol = "http:";
		url.host = "container";
		const forwarded = new Request(url, request);
		forwarded.headers.delete("host");
		return this.ctx.container.getTcpPort(PORT).fetch(forwarded);
	}

	async startAndWaitForPort() {
		const container = this.ctx.container;
		if (!container.running) {
			const env = {};
			for (const name of PASS_THROUGH) {
				if (this.env[name]) env[name] = String(this.env[name]);
			}
			env.CARCASS_PUBLIC_URL ??= (await this.ctx.storage.get("origin")) || "";
			env.CARCASS_DATA_DIR = "/data";
			container.start({
				image: container.images.base,
				instance: this.env.CARCASS_INSTANCE || "basic",
				enableInternet: true, // agents call the Claude API and the web
				env,
			});
		}
		await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);

		const port = container.getTcpPort(PORT);
		let lastError;
		for (let attempt = 0; attempt < 150; attempt++) {
			try {
				const response = await port.fetch("http://container/health", { signal: AbortSignal.timeout(1000) });
				await response.body?.cancel();
				if (response.ok) return;
				throw new Error(`Health check returned ${response.status}`);
			} catch (error) {
				lastError = error;
				await scheduler.wait(200);
			}
		}
		throw new Error(`Carcass did not become ready on port ${PORT}`, { cause: lastError });
	}
}

export default {
	fetch(request, env) {
		return env.CARCASS.getByName("main").fetch(request);
	},
	// Keep-alive: wakes the container (and restores it from the R2 backup) if it stopped.
	scheduled(event, env, ctx) {
		ctx.waitUntil(env.CARCASS.getByName("main").fetch("http://carcass/health"));
	},
};
