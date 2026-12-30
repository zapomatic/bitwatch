# Bitwatch

> Monitor Bitcoin addresses in the mempool and on-chain using the mempool.space API. Run your own node and monitor your own addresses privately. Get Telegram notifications for onchain and mempool activity relating to addresses.

![Bitwatch](./docs/screenshots/app.png)

![Bitwatch](./docs/screenshots/app_1.png)
![Bitwatch](./docs/screenshots/app_2.png)
![Bitwatch](./docs/screenshots/app_3.png)
![Bitwatch](./docs/screenshots/app_4.png)
![Bitwatch](./docs/screenshots/app_5.png)

## Features

- Real-time monitoring of Bitcoin addresses
- Option to use your own local node for privacy
- Supports collections of single addresses, or extended pub keys
- Optional live tracking through the mempool.space (or locally hosted) websocket: off by default and turned on per address, it re-checks a balance as soon as Mempool reports a transaction. A server may track only one address live (Mempool's default, set by `MEMPOOL.MAX_TRACKED_ADDRESSES`), while the others update on the regular check
- Double checks data against mempool.space (or locally hosted) API in a loop
- Track both on-chain and mempool activity
- Telegram notifications for balance changes
  - Route alerts to different Telegram chats per collection or per address (e.g. for shared setups with multiple miners or partners). A single bot serves everyone; once the main bot token and chat ID are saved, each recipient can send `/start` to the bot to get their chat ID. Overrides cascade most-specific-first: address → extended key/descriptor → collection → global default.
  - Manage Bitwatch from the global chat with bot commands: `/status`, `/address <name|address|path>`, `/accept <name|address|path>` (or `/accept all`), `/addaddress <collection> | <name> | <address>`, `/refresh <name|address|path>`, `/backup` (sends a database backup containing all addresses, expected balances and extended public keys, but not the bot token, and it is refused if the database holds a private key; the file is posted to the chat, so anyone in that chat can read it, and avoid using a shared group as the main chat), and `/help`. Per-collection/address override chats only receive alerts.
  - Choose where address links in alerts point (your configured mempool instance, public mempool.space, or plain text) and whether Telegram shows link previews, on the Integrations page.
- Configure auto-acceptance or alert mode of balance changes (chain_in, chain_out, mempool_in, mempool_out). New installs alert on all four by default: self-hosted mempool instances backed by Fulcrum/electrum report spends as a reduced `chain_in` rather than a `chain_out`, so ignoring inputs would miss outgoing funds.
  - setting to alert will send a notifiction to telegram and mark the UI and require manual acceptance of the transaction to save the expected state of the address
- Set and manage balance expectations
- Support for descriptors such as the following:
  - `wsh(sortedmulti(k,[fingerprint/path]xpub1/0/*,[fingerprint/path]xpub2/0/*,...))` monitors the receive branch. Use `multi` if the wallet keeps keys in a fixed order instead of sorting them.
  - A `#` checksum at the end is accepted but not verified. A combined `<0;1>` descriptor is not supported: add receive (`/0/*`) and change (`/1/*`) as two descriptors.
  - `Ypub` and `Zpub` keys belong to one cosigner of a multisig wallet, so they only work inside `multi` or `sortedmulti`. Testnet keys (`tpub`, `upub`, `vpub`) are not supported.
- Support for account-level extended public keys with hardened origin paths. For example, use `m/84'/0'/0'/0` with an xpub already derived at `m/84'/0'/0'` to monitor native SegWit receive addresses. The bare account path `m/84'/0'/0'` skips the receive branch, so it produces different addresses from the wallet's receive addresses.

Public keys cannot derive new hardened children. With an account-level key, include the wallet's receive (`/0`) or change (`/1`) branch after its account origin. Relative paths `m/0` and `m/1` infer the address type from the key prefix. With a plain xpub they produce legacy `1…` addresses. The equivalent native SegWit receive descriptor is `wpkh([fingerprint/84'/0'/0']xpub/0/*)`. Check the first derived address against your wallet before relying on alerts.


## Why?

There are many reasons you might want automated monitoring of Bitcoin addresses. Here are some examples:

- Know when Satoshi's coins move
- Monitor the Bitcoin Puzzle Transaction Addresses: https://www.blockchain.com/explorer/transactions/btc/08389f34c98c606322740c0be6a7125d9860bb8d5cb182c02f98461e5fa6cd15 to be alerted of LBC progress: https://lbc.cryptoguru.org/about
- Monitor honey pot keys that you've placed in plaintext across accounts (email, cloud storage, etc) to learn if/when those get compromised
- Monitor reserve wallets for exchanges
- Monitor Donation addresses for activity (for instance, this project address: bc1q67csgqm9muhynyd864tj2p48g8gachyg2nwara)

## Installation

Note that the main branch of this repo is ahead of releases and working on the next version update and may be unstable. Releases are available at: https://github.com/zapomatic/bitwatch/releases and are tagged with vM.m.p version numbers. Each versioned release is built as a docker image and is available on the releases page.

### As a Docker Container

```bash
# make a directory for bitwatch data
mkdir ~/.bitwatch

# on Linux only: the container runs as user 1000, so that user must own the data folder
# (if the folder belongs to root, writing db.json fails with EACCES and the app exits)
sudo chown 1000:1000 ~/.bitwatch

# run the container in the background; it restarts after a reboot until you stop it
docker run -d --name bitwatch --restart unless-stopped -p 3117:3117 -v ~/.bitwatch:/app/server/data ghcr.io/zapomatic/bitwatch:latest

# stop and remove the container
docker rm -f bitwatch
```

You can publish a different host port, for example `-p 8080:3117`. The page opens its WebSocket on the same host and port you use to load it.

To upgrade, pull the newest image, remove the container and run the `docker run` command again. Your data stays in `~/.bitwatch`:

```bash
docker pull ghcr.io/zapomatic/bitwatch:latest
docker rm -f bitwatch
docker run -d --name bitwatch --restart unless-stopped -p 3117:3117 -v ~/.bitwatch:/app/server/data ghcr.io/zapomatic/bitwatch:latest
```

### Access

Bitwatch has no login, so anyone who can reach port 3117 can use it. Keep it on a network you trust and do not expose it to the internet.

The server refuses connections from pages on other websites by comparing the browser's `Origin` with the `Host` header (ignoring the port). If you use your own reverse proxy, it must pass the original `Host` header (in nginx, `proxy_set_header Host $host;`) and support WebSocket upgrades on `/ws`.

A website can also point its own domain name at your Bitwatch address (DNS rebinding), so only these names are accepted by default:

- IP addresses, `localhost` and other names without a dot, such as `nas`
- names ending in `.local` (such as `umbrel.local`), `.localhost`, `.lan`, `.internal` or `.home.arpa`
- Tailscale names (`.ts.net`) and Tor addresses (`.onion`)

To open Bitwatch through any other domain, list it in the `ALLOWED_HOSTS` environment variable, separated by commas if there are several. Each name must match exactly:

```bash
docker run -d --name bitwatch --restart unless-stopped -p 3117:3117 -e ALLOWED_HOSTS=bitwatch.example.com -v ~/.bitwatch:/app/server/data ghcr.io/zapomatic/bitwatch:latest
```

### As an Umbrel App

Umbrel Home or greater hardware is recommended for running a sovereign monitoring node.

1. Click the "Install" button in the Umbrel app store
2. Wait for installation to complete
3. Access Bitwatch through your Umbrel dashboard

### Testing Latest Version on Umbrel (pre-app store release)

```bash
git clone https://github.com/zapomatic/bitwatch.git
cd bitwatch
rsync -av --exclude=".gitkeep" ./umbrel/* umbrel@umbrel.local:/home/umbrel/umbrel/app-stores/getumbrel-umbrel-apps-github-53f74447/bitwatch/
```

Then go to the Umbrel app store and install/update the "Bitwatch" app.

### Sovereign Monitoring Mode

If the desire is to run a sovereign monitoring node (for privacy reasons), the following steps can be taken:

1. Install the Umbrel app (or run docker container on desired hardware)
2. Install Fulcrum (faster electrum server, using Electrs will return 502 errors looking up address data on an Umbrel Home or Raspberry Pi device) -- NOTE: Fulcrum does not return the same API schema as electrs+esplora, which is what mempool.space public API uses so you will only see inputs with outputs subtracted from the balance
3. Install Mempool app
4. Configure Mempool to use Fulcrum as the server (right click on the Mempool app and under Settings, set the server to Fulcrum)
5. Wait for Fulcum/Mempool to sync
6. Restart Mempool
7. On the Bitwatch configuration page, set **API Endpoint** to the local Mempool instance (`http://10.21.21.26:3006` on Umbrel) and leave **Mempool UI** blank, so address links open your own instance. Existing users: clear **Mempool UI** if it shows `https://mempool.space`, then save.
   - https://github.com/getumbrel/umbrel-apps/blob/master/mempool/exports.sh#L1C24-L1C35
8. (optional) Configure Bitwatch to use a Telegram bot for notifications in the integrations page

### Development Setup

Use Node 22 (the version in `.nvmrc`). Playwright hangs when loading the tests on Node 24 and later.

```bash
npm run setup
npm run dev
```

`npm run dev` serves the API on port 3117 and the web page on http://localhost:3118.

### Testing

Install the Chromium browser once before running the end-to-end tests:

```bash
npx playwright install chromium
```

```bash
npm run test:e2e
```

or with UI debugging:

```bash
npm run test:e2e:debug
```

## Some Interesting Addresses to Monitor

By default, the app will ship monitoring the following addresses (as examples):

1. **Genesis Block Reward** - `1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa`
   - The original bitcoin genesis block reward address
   - Technically unspendable, but receives frequent transactions from Runestones
   - Great for testing monitoring functionality, but its monitor settings auto-accept incoming funds, so it never sends an alert. To test Telegram, edit it and set Chain In and Mempool In to Alert.
2. **The Hal Finney Address** - `12cbQLTFMXRnSzktFkuoG3eHoMeFtpTu3S`
   - The first user-to-user transaction source address in Bitcoin, sent to Hal Finney
3. **Early Block Reward Address** - `1HLoD9E4SDFFPDiYfNYnkBLQ85Y51J3Zb1`
   - One of the early block reward payout addresses (but the reward was moved)
4. **Puzzle Addresses** - https://www.blockchain.com/explorer/transactions/btc/08389f34c98c606322740c0be6a7125d9860bb8d5cb182c02f98461e5fa6cd15
   - The next few addresses that have not yet been found by the [Large Bitcoin Collider](https://lbc.cryptoguru.org/about) project (or by others)

Of course, services like [Arkham](https://intel.arkm.com/explorer/entity/satoshi-nakamoto) have a full tracker for Satoshi's addresses, but we want to check our own addresses (and probably privately with our own node)

## Contributing

Pull requests are welcome. For major changes, please open an issue first to discuss what you would like to change.

## License

MIT

## Donations

If you'd like to donate to the project, you can send BTC to the following address:

```
bc1q67csgqm9muhynyd864tj2p48g8gachyg2nwara
```

Or keysend a thanks over LN to: Zap-O-Matic:

```
026d0169e8c220d8e789de1e7543f84b9041bbb3e819ab14b9824d37caa94f1eb2
```

Or send a tip to the project via the following address:

```
zapomatic@getalby.com
```

Or open a channel with Zap-O-Matic:

https://zapomatic.github.io/
