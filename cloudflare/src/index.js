// Front door for Carcass on Cloudflare. One container runs the whole app; this Worker
// starts it on demand, waits until it answers /health, and forwards every request to it.
import { DurableObject } from "cloudflare:workers";

const PORT = 8787; // the port the Dockerfile's uvicorn listens on
const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000; // the cron below pings well inside this

// Settings handed to the app inside the container: every variable and secret whose name starts
// with one of these prefixes, so new settings work without editing this file. Unset ones are left out.
const PREFIXES = ["CARCASS_", "ANTHROPIC_", "R2_", "STRIPE_"];

// Backups without R2 keys: the app sends its database here, and this Worker keeps it in the
// bucket bound as BACKUPS (wrangler.jsonc). The app proves it's the app with a token only this
// Worker and the container know.
const BACKUP_PATH = "/__carcass/backup";
const BACKUP_OBJECT = "carcass.db";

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
		if (url.pathname === BACKUP_PATH) return this.backup(request);
		// The keep-alive ping only wakes a station that has been opened once (so the app knows its address).
		if (url.hostname === "carcass" && !(await this.ctx.storage.get("origin"))) return new Response("waiting for a first visit", { status: 202 });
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

	async backupToken() {
		let t = await this.ctx.storage.get("backupToken");
		if (!t) {
			t = crypto.randomUUID() + crypto.randomUUID();
			await this.ctx.storage.put("backupToken", t);
		}
		return t;
	}

	async backup(request) {
		if (!this.env.BACKUPS) return new Response("no backup bucket bound", { status: 404 });
		const want = new TextEncoder().encode(await this.backupToken());
		const got = new TextEncoder().encode(request.headers.get("X-Carcass-Backup") || "");
		if (got.byteLength !== want.byteLength || !crypto.subtle.timingSafeEqual(got, want)) return new Response("forbidden", { status: 403 });
		if (request.method === "GET") {
			const obj = await this.env.BACKUPS.get(BACKUP_OBJECT);
			return obj ? new Response(obj.body, { headers: { "Content-Type": "application/octet-stream" } }) : new Response("no backup yet", { status: 404 });
		}
		if (request.method === "PUT") {
			const body = await request.arrayBuffer();
			if (body.byteLength < 1024) return new Response("too small to be a database", { status: 400 });
			await this.env.BACKUPS.put(BACKUP_OBJECT, body);
			return new Response("saved");
		}
		return new Response("method not allowed", { status: 405 });
	}

	async startAndWaitForPort() {
		const container = this.ctx.container;
		if (!container.running) {
			const env = {};
			for (const [name, value] of Object.entries(this.env)) {
				if (typeof value === "string" && value && PREFIXES.some((p) => name.startsWith(p))) env[name] = value;
			}
			const origin = (await this.ctx.storage.get("origin")) || "";
			env.CARCASS_PUBLIC_URL ??= origin;
			env.CARCASS_DATA_DIR = "/data";
			if (this.env.BACKUPS && origin && !env.R2_ACCESS_KEY_ID) {
				env.CARCASS_BACKUP_URL = origin + BACKUP_PATH;
				env.CARCASS_BACKUP_TOKEN = await this.backupToken();
			}
			// No owner password secret: the first visitor picks one at /setup (and pastes the AI key there).
			if (!env.CARCASS_OWNER_TOKEN) env.CARCASS_SETUP = "1";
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
