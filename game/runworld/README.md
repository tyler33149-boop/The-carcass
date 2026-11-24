# New Age Renaissance (Milestone 1): ready for RUN.world

The crew's game (mmorpg-prototype-m1.html) turned into a project RUN.world accepts:
- Three.js r128 is built in (RUN.world blocks scripts from other sites).
- Saves go to the player's RUN.world storage (RUN.world has no browser storage).
- `public/thumbnail.jpg` is the 512 x 512 cover image RUN.world requires (taken from the game; swap in a nicer one any time, same size).
- `dist/` is already built for RUN.world, and `dist-web/` for any other website (it saves in the browser).

You need a computer (Windows, Mac or Linux) for the steps below; RUN.world's tool runs in a terminal.

## Put it on RUN.world (free to deploy)
1. Install Node.js 20 or newer: https://nodejs.org
2. Install the RUN.world tool:
   - Windows (PowerShell): `irm https://github.com/series-ai/rundot-cli-releases/releases/latest/download/install.ps1 | iex`
   - Mac / Linux (Terminal): `curl -fsSL https://github.com/series-ai/rundot-cli-releases/releases/latest/download/install.sh | bash`
   Close and reopen the terminal, then check it with `rundot --help`.
3. Unzip this folder, open a terminal inside it, and run:
   ```
   rundot login
   rundot init --name "New Age Renaissance"
   npm install
   npm run build
   rundot deploy
   ```
   `init` registers the game once and writes `game.config.prod.json` (keep it). `deploy` gives you a **private link**: anyone with it can play, on the web or in the RUN.world app.
4. When you're happy with it: `rundot deploy --public` lists it on Explore after RUN.world reviews it. Add search words with `rundot game set-keywords "survival,crafting,mmorpg,3d"`.
5. After changing the game: `npm run build` then `rundot deploy` again (a public update needs a higher version: `rundot deploy --public --bump minor`).

Check `rundot --help` if a command has moved: these follow RUN.world's SDK docs (version 5.39).

## Put it anywhere else (also free)
Upload the contents of `dist-web/` (rebuild with `npm run build:web`):
- **itch.io**: new project, Kind = HTML, upload a zip of the files *inside* `dist-web/`, tick "This file will be played in the browser".
- **GitHub Pages / Cloudflare Pages / Netlify**: drag the `dist-web/` folder in; you get your own free link.

## Play it locally
`npm install` then `npm run dev` and open the link it prints.

## Controls
WASD / arrows move, drag to turn the camera, E mine / open / craft, R respawn, Esc close.
